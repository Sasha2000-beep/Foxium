using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;

[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.6.2")]

internal static class UpdaterSecurityTests
{
    static Type updater;
    static int checks;

    static object Call(string method, params object[] args)
    {
        return updater.GetMethod(method, BindingFlags.NonPublic | BindingFlags.Static).Invoke(null, args);
    }

    static void Check(bool success, string name)
    {
        if (!success) throw new Exception("FAIL: " + name);
        Console.WriteLine("PASS: " + name);
        checks++;
    }

    static void Reject(string name, Action operation)
    {
        try { operation(); }
        catch (TargetInvocationException error)
        {
            Check(error.InnerException != null, name);
            return;
        }
        throw new Exception("FAIL: accepted " + name);
    }

    static int Main(string[] args)
    {
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
        updater = Assembly.LoadFrom(Path.GetFullPath(args[0])).GetType("FoxiumUpdater", true);
        string directory = Path.Combine(Path.GetTempPath(), "foxium-security-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        try
        {
            foreach (string path in new[] { "../outside.exe", "/absolute.exe", "C:\\bad.exe", "a\\..\\bad.exe", "a.exe:stream", "NUL.txt", "com1.exe", "a. ", "a./b", "a//b", "a\\b " })
                Reject("reject path " + path, () => Call("SafePath", directory, path));
            Check((string)Call("SafePath", directory, "locales/ru.pak") == Path.Combine(directory, "locales", "ru.pak"), "normal release path");
            foreach (string path in new[] { "User Data/Preferences", "User Data\\Cookies", ".foxium-update-x/test", "foxium-update-disabled", "foxium-update-state.json" })
                Check((bool)Call("ForbiddenArchivePath", path), "forbid protected path " + path);
            foreach (string url in new[] { "http://github.com/x", "https://github.com.evil.example/x", "https://github.com:444/x", "https://user@github.com/x", "https://127.0.0.1/x", "https://example.com/x" })
                Check(!(bool)Call("AllowedDownloadUri", new Uri(url)), "reject URL " + url);
            foreach (string url in new[] { "https://github.com/x", "https://release-assets.githubusercontent.com/x", "https://objects.githubusercontent.com/x" })
                Check((bool)Call("AllowedDownloadUri", new Uri(url)), "allow URL " + url);
            string version = Path.Combine(directory, "foxium-version.txt");
            Reject("missing installed version", () => Call("ReadInstalledVersion", version));
            File.WriteAllText(version, "broken");
            Reject("invalid installed version", () => Call("ReadInstalledVersion", version));
            File.WriteAllText(version, "201");
            Check((int)Call("ReadInstalledVersion", version) == 201, "valid installed version");
            Check((string)Call("Quote", "C:\\path with spaces\\") == "\"C:\\path with spaces\\\\\"", "Windows trailing-slash argument quoting");
            string stage = Path.Combine(directory, "stage");
            Directory.CreateDirectory(stage);
            string zip = Path.Combine(directory, "bad.zip");
            using (var file = ZipFile.Open(zip, ZipArchiveMode.Create))
            using (var writer = new StreamWriter(file.CreateEntry("Foxium/../escaped.exe").Open())) writer.Write("test");
            Reject("ZIP path escape", () => Call("Extract", zip, stage));
            Check(!File.Exists(Path.Combine(directory, "escaped.exe")), "ZIP did not write outside staging");
            string longDirectory = Path.Combine(directory, new string('a', 100), new string('b', 100), new string('c', 35));
            Directory.CreateDirectory((string)Call("LongPath", longDirectory));
            string longArchive = Path.Combine(directory, "long.zip");
            using (var file = ZipFile.Open(longArchive, ZipArchiveMode.Create))
            using (var writer = new StreamWriter(file.CreateEntry("Foxium/resources/test.txt").Open())) writer.Write("long path test");
            Call("Extract", longArchive, longDirectory);
            string longFile = Path.Combine(longDirectory, "resources", "test.txt");
            Check(longFile.Length > 260 && File.ReadAllText((string)Call("LongPath", longFile)) == "long path test", "extract beyond MAX_PATH");
            string extendedStage = (string)Call("LongPath", Path.Combine(directory, "extended-stage"));
            Directory.CreateDirectory(extendedStage);
            Call("Extract", longArchive, extendedStage);
            Check(File.ReadAllText(Path.Combine(extendedStage, "resources", "test.txt")) == "long path test", "extract ZIP using extended staging path");
            string installRoot = Path.Combine(longDirectory, "install");
            string installFile = Path.Combine(installRoot, "resources", "test.txt");
            Directory.CreateDirectory((string)Call("LongPath", Path.GetDirectoryName(installFile)));
            File.WriteAllText((string)Call("LongPath", installFile), "old file");
            updater.GetField("root", BindingFlags.NonPublic | BindingFlags.Static).SetValue(null, installRoot);
            string separateStage = Path.Combine(directory, "install-stage");
            Directory.CreateDirectory(separateStage);
            Call("Extract", longArchive, separateStage);
            Call("Install", separateStage, Path.Combine(directory, "backup"));
            Check(File.ReadAllText((string)Call("LongPath", installFile)) == "long path test", "replace file beyond MAX_PATH");
            if (args.Length > 1)
            {
                byte[] signed = File.ReadAllBytes(args[1]);
                Check(Call("ParseSignedRelease", (object)signed) != null, "valid published RSA manifest");
                string text = Encoding.UTF8.GetString(signed);
                int position = text.IndexOf("\"signature\":\"", StringComparison.Ordinal) + "\"signature\":\"".Length;
                char[] tampered = text.ToCharArray();
                tampered[position] = tampered[position] == 'A' ? 'B' : 'A';
                Reject("tampered RSA signature", () => Call("ParseSignedRelease", (object)Encoding.UTF8.GetBytes(tampered)));
            }
            Console.WriteLine("Security tests passed: " + checks);
            return 0;
        }
        finally { Directory.Delete((string)Call("LongPath", directory), true); }
    }
}
