using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.6.2")]

internal static class FoxiumUpdater
{
    const string Feed = "https://github.com/Sasha2000-beep/Foxium/releases/latest/download/foxium-update.json";
    const string ReleasePrefix = "https://github.com/Sasha2000-beep/Foxium/releases/download/";
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static string root;
    static string profile;
    static int parent;
    static bool automatic;

    sealed class Envelope { public string payload { get; set; } public string signature { get; set; } }
    sealed class Release { public int version { get; set; } public string url { get; set; } public string sha256 { get; set; } public long size { get; set; } }

    static int Main(string[] args)
    {
        // Keep the modern .NET path implementation in both launcher and worker.
        // These switches do not alter Windows system policy.
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
        if (args.Length != 4 && args.Length != 5) return 2;
        if (args.Length == 5 && args[4] != "worker") return 2;
        if (args[3] != "automatic" && args[3] != "manual") return 2;
        root = Path.GetFullPath(args[0]).TrimEnd(Path.DirectorySeparatorChar);
        profile = Path.GetFullPath(args[1]);
        if (!Int32.TryParse(args[2], out parent)) return 2;
        if (parent <= 0) return 2;
        automatic = args[3] == "automatic";
        if (!File.Exists(LongPath(Path.Combine(root, "Foxium.exe")))) return 2;
        RejectLinks(root);
        // Run from a temporary copy so the update may replace the updater itself.
        if (args.Length == 4)
        {
            string temporary = Path.Combine(Path.GetTempPath(), "FoxiumUpdater-" + Guid.NewGuid().ToString("N") + ".exe");
            File.Copy(LongPath(System.Reflection.Assembly.GetExecutingAssembly().Location), LongPath(temporary));
            Process.Start(new ProcessStartInfo(temporary, String.Join(" ", args.Select(Quote)) + " worker") { UseShellExecute = false, CreateNoWindow = true });
            return 0;
        }
        string mutexName;
        using (var sha = SHA256.Create()) mutexName = "Local\\FoxiumUpdate-" + Hex(sha.ComputeHash(Encoding.UTF8.GetBytes(root.ToUpperInvariant())));
        using (var mutex = new Mutex(false, mutexName))
        {
            try { if (!mutex.WaitOne(0)) return 0; }
            catch (AbandonedMutexException) { }
            try { Run(); return 0; }
            catch (Exception) { Status("error", "Не удалось безопасно проверить или установить обновление."); return 1; }
            finally { mutex.ReleaseMutex(); }
        }
    }

    static void Run()
    {
        if (automatic && File.Exists(LongPath(Path.Combine(root, "foxium-update-disabled")))) return;
        Status("checking", "Проверка обновлений…");
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        string feed = Feed;
        // A test feed is accepted only from a named isolated fixture directory
        // when this executable explicitly runs in the test build.
#if FOXIUM_UPDATE_TEST
        feed = Path.Combine(root, "fixture", "foxium-update.json");
#endif
        byte[] manifest = DownloadBytes(feed, 65536);
        Release release = ParseSignedRelease(manifest);
        int installed = ReadInstalledVersion(Path.Combine(root, "foxium-version.txt"));
        if (release.version <= installed) { Status("current", "Установлена последняя версия Foxium."); return; }
        if (release.size <= 0 || release.size > 2000000000L) throw new InvalidDataException("Недопустимый размер обновления.");
        string work = LongPath(Path.Combine(root, ".foxium-update-" + Guid.NewGuid().ToString("N")));
        RejectLinks(work);
        Directory.CreateDirectory(work);
        bool preserveRecovery = false;
        try
        {
            string package = Path.Combine(work, "release.zip");
            Status("downloading", "Загрузка обновления…");
            DownloadFile(release.url, package, release.size);
            using (var sha = SHA256.Create())
            using (var stream = File.OpenRead(package))
                if (!String.Equals(Hex(sha.ComputeHash(stream)), release.sha256, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("Контрольная сумма обновления не совпадает.");
            string stage = Path.Combine(work, "stage");
            Directory.CreateDirectory(stage);
            Extract(package, stage);
            foreach (string required in new[] { "Foxium.exe", "chrome.dll", "resources.pak", "FoxiumUpdater.exe", "foxium-version.txt" })
                if (!File.Exists(Path.Combine(stage, required))) throw new InvalidDataException("В пакете отсутствует " + required);
            if (File.ReadAllText(Path.Combine(stage, "foxium-version.txt")).Trim() != release.version.ToString())
                throw new InvalidDataException("Версия пакета не совпадает с манифестом.");
            if (automatic && File.Exists(LongPath(Path.Combine(root, "foxium-update-disabled")))) { Status("idle", "Автообновление выключено."); return; }
            Status("ready", "Обновление проверено. Foxium перезапустится.");
            DateTime deadline = DateTime.UtcNow.AddMinutes(2);
            while (BrowserRunning())
            {
                if (DateTime.UtcNow >= deadline) { Status("deferred", "Обновление готово. Закройте Foxium и повторите проверку."); return; }
                Thread.Sleep(250);
            }
            Status("installing", "Установка обновления…");
            preserveRecovery = true;
            Install(stage, Path.Combine(work, "backup"));
            preserveRecovery = false;
            Status("current", "Foxium успешно обновлён.");
#if !FOXIUM_UPDATE_TEST
            Process.Start(new ProcessStartInfo(Path.Combine(root, "Foxium.exe"), "--user-data-dir=" + Quote(profile) + " --restore-last-session --no-first-run --no-default-browser-check") { UseShellExecute = false, WorkingDirectory = root });
#endif
        }
        finally
        {
            if (!preserveRecovery && Directory.Exists(work))
            {
                try { Directory.Delete(work, true); } catch (IOException) { }
            }
        }
    }

    static Release ParseSignedRelease(byte[] bytes)
    {
        Envelope envelope = Json.Deserialize<Envelope>(Encoding.UTF8.GetString(bytes));
        byte[] payload = Convert.FromBase64String(envelope.payload);
        byte[] signature = Convert.FromBase64String(envelope.signature);
        using (var rsa = new RSACryptoServiceProvider())
        {
            rsa.PersistKeyInCsp = false;
            rsa.FromXmlString(UpdatePublicKey.Xml);
            if (!rsa.VerifyData(payload, CryptoConfig.MapNameToOID("SHA256"), signature))
                throw new CryptographicException("Подпись обновления недействительна.");
        }
        Release release = Json.Deserialize<Release>(Encoding.UTF8.GetString(payload));
        if (release == null || release.version <= 0 || release.sha256 == null || release.sha256.Length != 64 ||
            !release.sha256.All(c => Uri.IsHexDigit(c)) || release.url == null)
            throw new InvalidDataException("Некорректный манифест обновления.");
#if !FOXIUM_UPDATE_TEST
        Uri releaseUri;
        if (!release.url.StartsWith(ReleasePrefix, StringComparison.Ordinal) ||
            !Uri.TryCreate(release.url, UriKind.Absolute, out releaseUri) || !AllowedDownloadUri(releaseUri) ||
            releaseUri.Host != "github.com" || !releaseUri.AbsolutePath.StartsWith("/Sasha2000-beep/Foxium/releases/download/", StringComparison.Ordinal) ||
            !releaseUri.AbsolutePath.EndsWith("/Foxium-Windows-x64.zip", StringComparison.Ordinal) ||
            releaseUri.Query.Length != 0 || releaseUri.Fragment.Length != 0)
            throw new InvalidDataException("Некорректный адрес обновления.");
#endif
        return release;
    }

    static byte[] DownloadBytes(string url, int limit)
    {
        using (var input = Open(url))
        using (var output = new MemoryStream())
        {
            CopyLimited(input, output, limit);
            return output.ToArray();
        }
    }

    static Stream Open(string url)
    {
#if FOXIUM_UPDATE_TEST
        if (Path.IsPathRooted(url)) return File.OpenRead(url);
#endif
        Uri current = new Uri(url, UriKind.Absolute);
        for (int redirects = 0; redirects <= 5; redirects++)
        {
            if (!AllowedDownloadUri(current)) throw new InvalidDataException("Недопустимый адрес загрузки.");
            var request = (HttpWebRequest)WebRequest.Create(current);
            request.UserAgent = "FoxiumUpdater/2";
            request.Timeout = 30000;
            request.ReadWriteTimeout = 30000;
            request.AllowAutoRedirect = false;
            request.UseDefaultCredentials = false;
            var response = (HttpWebResponse)request.GetResponse();
            if (response.StatusCode == HttpStatusCode.OK) return response.GetResponseStream();
            using (response)
            {
                int status = (int)response.StatusCode;
                Uri next;
                if (status < 300 || status > 399 || !Uri.TryCreate(current, response.Headers["Location"], out next))
                    throw new InvalidDataException("Недопустимый ответ сервера обновления.");
                current = next;
            }
        }
        throw new InvalidDataException("Превышено число перенаправлений.");
    }

    static bool AllowedDownloadUri(Uri uri)
    {
        return uri.IsAbsoluteUri && uri.Scheme == Uri.UriSchemeHttps && uri.Port == 443 &&
            uri.UserInfo.Length == 0 && (uri.Host == "github.com" ||
            uri.Host == "release-assets.githubusercontent.com" || uri.Host == "objects.githubusercontent.com");
    }

    static int ReadInstalledVersion(string path)
    {
        RejectLinks(path);
        path = LongPath(path);
        int version;
        if (!File.Exists(path) || !Int32.TryParse(File.ReadAllText(path), out version) || version <= 0)
            throw new InvalidDataException("Не удалось подтвердить установленную версию.");
        return version;
    }

    static void DownloadFile(string url, string path, long size)
    {
        using (var input = Open(url))
        using (var output = File.Create(path))
        {
            CopyLimited(input, output, size);
            if (output.Length != size) throw new InvalidDataException("Загрузка обновления прервана.");
        }
    }

    static void CopyLimited(Stream input, Stream output, long limit)
    {
        byte[] buffer = new byte[65536];
        long length = 0;
        int count;
        while ((count = input.Read(buffer, 0, buffer.Length)) != 0)
        {
            length += count;
            if (length > limit) throw new InvalidDataException("Превышен размер файла обновления.");
            output.Write(buffer, 0, count);
        }
    }

    static void Extract(string package, string stage)
    {
        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        long total = 0;
        using (var zip = ZipFile.OpenRead(LongPath(package)))
        {
            foreach (var entry in zip.Entries)
            {
                if (entry.Name.Length == 0) continue;
                if (!entry.FullName.StartsWith("Foxium/", StringComparison.Ordinal)) throw new InvalidDataException("Неверная структура архива.");
                string path = entry.FullName.Substring("Foxium/".Length);
                string destination = LongPath(SafePath(stage, path));
                if (!paths.Add(destination) || ForbiddenArchivePath(path))
                    throw new InvalidDataException("Недопустимый файл в архиве.");
                total += entry.Length;
                if (total > 4000000000L) throw new InvalidDataException("Слишком большой архив.");
                RejectLinks(destination);
                Directory.CreateDirectory(Path.GetDirectoryName(destination));
                entry.ExtractToFile(destination);
            }
        }
    }

    static string SafePath(string directory, string relative)
    {
        if (String.IsNullOrEmpty(relative) || Path.IsPathRooted(relative) ||
            relative.Split('/', '\\').Any(part => !SafePathPart(part)))
            throw new InvalidDataException("Недопустимый путь обновления.");
        // Extended Windows paths do not convert ZIP's forward slashes.
        string result = Path.GetFullPath(Path.Combine(directory, relative.Replace('/', Path.DirectorySeparatorChar)));
        if (!result.StartsWith(directory.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Путь вне каталога Foxium.");
        return result;
    }

    // Apply the Windows extended-length prefix only to an absolute, validated
    // filesystem path. The path validator rejects alternate streams, devices,
    // dot segments and directory escapes before this conversion.
    static string LongPath(string path)
    {
        string full = Path.GetFullPath(path);
        if (full.StartsWith(@"\\?\", StringComparison.Ordinal)) return full;
        if (full.StartsWith(@"\\", StringComparison.Ordinal)) return @"\\?\UNC\" + full.Substring(2);
        return @"\\?\" + full;
    }

    static bool SafePathPart(string part)
    {
        if (part.Length == 0 || part == "." || part == ".." || part.EndsWith(".") || part.EndsWith(" ") ||
            part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return false;
        string stem = part.Split('.')[0].TrimEnd(' ').ToUpperInvariant();
        return !new[] { "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$" }.Contains(stem) &&
            !(stem.Length == 4 && (stem.StartsWith("COM") || stem.StartsWith("LPT")) &&
              ("123456789¹²³".IndexOf(stem[3]) >= 0));
    }

    static bool ForbiddenArchivePath(string relative)
    {
        string first = relative.Split('/', '\\')[0];
        return first.Equals("User Data", StringComparison.OrdinalIgnoreCase) ||
            first.StartsWith(".foxium", StringComparison.OrdinalIgnoreCase) ||
            first.Equals("foxium-update-state.json", StringComparison.OrdinalIgnoreCase) ||
            first.Equals("foxium-update-disabled", StringComparison.OrdinalIgnoreCase);
    }

    static void RejectLinks(string path)
    {
        for (string check = Path.GetFullPath(path); !String.IsNullOrEmpty(check); check = Path.GetDirectoryName(check))
        {
            try
            {
                if ((File.GetAttributes(LongPath(check)) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("Недопустимая ссылка в каталоге Foxium.");
            }
            catch (FileNotFoundException) { }
            catch (DirectoryNotFoundException) { }
        }
    }

    static bool BrowserRunning()
    {
        foreach (Process process in Process.GetProcessesByName("Foxium"))
        using (process)
        {
            try { if (String.Equals(process.MainModule.FileName, Path.Combine(root, "Foxium.exe"), StringComparison.OrdinalIgnoreCase)) return true; }
            catch (Exception) { if (process.Id == parent) return true; }
        }
        return false;
    }

    static void Install(string stage, string backup)
    {
        stage = LongPath(stage);
        backup = LongPath(backup);
        var changed = new List<string>();
        Directory.CreateDirectory(backup);
        try
        {
            var files = Directory.GetFiles(stage, "*", SearchOption.AllDirectories)
                .OrderBy(file => Path.GetFileName(file) == "foxium-version.txt" ? 1 : 0);
            foreach (string file in files)
            {
                if (BrowserRunning()) throw new IOException("Foxium снова запущен. Установка отложена.");
                string relative = file.Substring(stage.Length + 1);
                string destination = LongPath(SafePath(root, relative));
                string previous = SafePath(backup, relative);
                RejectLinks(destination);
                RejectLinks(previous);
                Directory.CreateDirectory(Path.GetDirectoryName(destination));
                if (File.Exists(destination))
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(previous));
                    File.Replace(file, destination, previous, true);
                }
                else File.Move(file, destination);
                changed.Add(relative);
            }
        }
        catch
        {
            foreach (string relative in changed.AsEnumerable().Reverse())
            {
                string destination = LongPath(SafePath(root, relative));
                string previous = SafePath(backup, relative);
                RejectLinks(destination);
                RejectLinks(previous);
                if (File.Exists(previous)) File.Replace(previous, destination, null, true);
                else File.Delete(destination);
            }
            throw;
        }
    }

    static void Status(string state, string message)
    {
        string path = Path.Combine(root, "foxium-update-state.json");
        RejectLinks(path);
        path = LongPath(path);
        string temporary = path + "." + Guid.NewGuid().ToString("N");
        File.WriteAllText(temporary, Json.Serialize(new { state, message, pid = parent }), new UTF8Encoding(false));
        if (File.Exists(path)) File.Replace(temporary, path, null, true);
        else File.Move(temporary, path);
    }
    static string Quote(string value)
    {
        var result = new StringBuilder("\"");
        int slashes = 0;
        foreach (char character in value)
        {
            if (character == '\\') { slashes++; continue; }
            result.Append('\\', character == '"' ? slashes * 2 + 1 : slashes);
            result.Append(character);
            slashes = 0;
        }
        result.Append('\\', slashes * 2);
        return result.Append('"').ToString();
    }
    static string Hex(byte[] value) { return BitConverter.ToString(value).Replace("-", "").ToLowerInvariant(); }
}
