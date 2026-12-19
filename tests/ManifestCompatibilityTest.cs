using System;
using System.IO;
using System.Reflection;

internal static class ManifestCompatibilityTest
{
    static int Main(string[] args)
    {
        var type = Assembly.LoadFrom(Path.GetFullPath(args[0])).GetType("FoxiumUpdater", true);
        var method = type.GetMethod("ParseSignedRelease", BindingFlags.NonPublic | BindingFlags.Static);
        var release = method.Invoke(null, new object[] { File.ReadAllBytes(args[1]) });
        int version = (int)release.GetType().GetProperty("version").GetValue(release, null);
        if (version != Int32.Parse(args[2])) throw new Exception("Unexpected signed version");
        Console.WriteLine("PASS: updater accepts signed manifest for version " + version);
        return 0;
    }
}
