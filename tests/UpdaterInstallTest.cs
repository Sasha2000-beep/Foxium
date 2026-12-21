using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;

internal static class UpdaterInstallTest
{
    static int Main(string[] args)
    {
        // Match the updater entry point when invoking private methods.
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
        string fixture = Path.Combine(Path.GetFullPath(args[3]), "upgrade-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(fixture);
        ZipFile.ExtractToDirectory(args[1], fixture);
        string root = Path.Combine(fixture, "Foxium");
        string stage = Path.Combine(fixture, "stage");
        Directory.CreateDirectory(stage);
        var type = Assembly.LoadFrom(Path.GetFullPath(args[0])).GetType("FoxiumUpdater", true);
        var flags = BindingFlags.Static | BindingFlags.NonPublic;
        type.GetField("root", flags).SetValue(null, root);
        string extendedStage = (string)type.GetMethod("LongPath", flags).Invoke(null, new object[] { stage });
        type.GetMethod("Extract", flags).Invoke(null, new object[] { Path.GetFullPath(args[2]), extendedStage });
        type.GetMethod("Install", flags).Invoke(null, new object[] { stage, Path.Combine(fixture, "backup") });
        string expectedVersion = args.Length > 4 ? args[4] : "203";
        if (File.ReadAllText(Path.Combine(root, "foxium-version.txt")).Trim() != expectedVersion)
            throw new Exception("Version was not updated");
        using (var zip = ZipFile.OpenRead(args[2]))
        using (var sha = SHA256.Create())
        {
            foreach (string name in new[] { "Foxium.exe", "FoxiumUpdater.exe", "chrome.dll", "resources.pak" })
            {
                byte[] expected, installed;
                using (var source = zip.GetEntry("Foxium/" + name).Open()) expected = sha.ComputeHash(source);
                using (var file = File.OpenRead(Path.Combine(root, name))) installed = sha.ComputeHash(file);
                if (BitConverter.ToString(expected) != BitConverter.ToString(installed))
                    throw new Exception("File differs after installation: " + name);
                Console.WriteLine("PASS: " + name);
            }
        }
        Console.WriteLine("PASS: isolated installation upgraded to version " + expectedVersion);
        return 0;
    }
}
