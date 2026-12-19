import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const product = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(process.argv[2] || 'C:/QuartzBuild/src');
const assetSource = join(product, 'extensions', 'Start');
const resourceRoot = 'chrome/browser/resources';
const componentPath = 'foxium_start';
const assetTarget = join(source, resourceRoot, componentPath);
const key = readFileSync(join(product, 'extensions', 'Start-component-public-key.txt'), 'utf8').trim();
const id = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex')
  .slice(0, 32).replace(/[0-9a-f]/g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
const files = readdirSync(assetSource, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => relative(assetSource, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
  .sort();
const manifest = JSON.parse(readFileSync(join(assetSource, 'manifest.json'), 'utf8'));
manifest.key = key;
manifest.incognito = 'not_allowed';

const changes = new Map();
function replace(path, from, to) {
  const contents = changes.get(path) ?? readFileSync(join(source, path), 'utf8').replaceAll('\r\n', '\n');
  if (contents.includes(to)) return;
  if (contents.split(from).length !== 2) throw new Error('Unexpected source: ' + path + ' / ' + from);
  changes.set(path, contents.replace(from, to));
}

const includes = files.map(file => {
  const name = 'IDR_FOXIUM_START_' + file.toUpperCase().replace(/[^A-Z0-9]/g, '_');
  return '      <include name="' + name + '" file="' + componentPath + '/' + file + '" type="BINDATA" />';
});
const grd = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<grit latest_public_release="0" current_release="1">',
  '  <outputs>',
  '    <output filename="grit/foxium_start_resources.h" type="rc_header">',
  "      <emit emit_type='prepend'></emit>",
  '    </output>',
  '    <output filename="grit/foxium_start_resources_map.cc" type="resource_file_map_source" />',
  '    <output filename="grit/foxium_start_resources_map.h" type="resource_map_header" />',
  '    <output filename="foxium_start_resources.pak" type="data_package" />',
  '  </outputs>',
  '  <release seq="1">',
  '    <includes>',
  ...includes,
  '    </includes>',
  '  </release>',
  '</grit>',
  '',
].join('\n');

replace(resourceRoot + '/BUILD.gn', '  grit("component_extension_resources") {', [
  '  grit("foxium_start_resources") {',
  '    source = "foxium_start_resources.grd"',
  '    inputs = [',
  ...files.map(file => '      "' + componentPath + '/' + file + '",'),
  '    ]',
  '    outputs = [',
  '      "grit/foxium_start_resources.h",',
  '      "grit/foxium_start_resources_map.cc",',
  '      "grit/foxium_start_resources_map.h",',
  '      "foxium_start_resources.pak",',
  '    ]',
  '    output_dir = "$root_gen_dir/chrome"',
  '  }',
  '',
  '  grit("component_extension_resources") {',
].join('\n'));
replace(resourceRoot + '/BUILD.gn', '      ":component_extension_resources",', '      ":component_extension_resources",\n      ":foxium_start_resources",');
replace('chrome/chrome_paks.gni', '        "$root_gen_dir/chrome/component_extension_resources.pak",', '        "$root_gen_dir/chrome/component_extension_resources.pak",\n        "$root_gen_dir/chrome/foxium_start_resources.pak",');
replace('chrome/chrome_paks.gni', '        "//chrome/browser/resources:component_extension_resources",', '        "//chrome/browser/resources:component_extension_resources",\n        "//chrome/browser/resources:foxium_start_resources",');
replace('chrome/browser/extensions/BUILD.gn', '    "//chrome/browser/resources:component_extension_resources",', '    "//chrome/browser/resources:component_extension_resources",\n    "//chrome/browser/resources:foxium_start_resources",');
replace('tools/gritsettings/resource_ids.spec', '  # Thinking about appending to the end?', '  # Foxium bundled extension. Keep existing Chromium resource ranges stable.\n  "chrome/browser/resources/foxium_start_resources.grd": {\n    "META": {"sizes": {"includes": [100]}},\n    "includes": [14000],\n  },\n\n  # Thinking about appending to the end?');

const loader = 'chrome/browser/extensions/component_loader.cc';
replace(loader, '#include "chrome/grit/contextual_tasks_extension_resources.h"', '#include "chrome/grit/contextual_tasks_extension_resources.h"\n#include "chrome/grit/foxium_start_resources.h"');
replace(loader, 'void ComponentLoader::AddNewTabPageExtension() {', 'void ComponentLoader::AddNewTabPageExtension() {\n  if (profile_util::ProfileCanUseNonComponentExtensions(profile_)) {\n    Add(IDR_FOXIUM_START_MANIFEST_JSON,\n        base::FilePath(FILE_PATH_LITERAL("foxium_start")));\n    return;\n  }');
const allowlist = 'chrome/browser/extensions/component_extensions_allowlist/allowlist.cc';
replace(allowlist, '#include "chrome/grit/contextual_tasks_extension_resources.h"', '#include "chrome/grit/contextual_tasks_extension_resources.h"\n#include "chrome/grit/foxium_start_resources.h"');
replace(allowlist, '      extension_misc::kContextualTasksExtensionId,', '      extension_misc::kContextualTasksExtensionId,\n      "' + id + '",  // Foxium Start');
replace(allowlist, '    case IDR_CONTEXTUAL_TASKS_EXTENSION_MANIFEST_JSON:', '    case IDR_CONTEXTUAL_TASKS_EXTENSION_MANIFEST_JSON:\n    case IDR_FOXIUM_START_MANIFEST_JSON:');
const manager = 'chrome/browser/extensions/chrome_component_extension_resource_manager.cc';
replace(manager, '#include "chrome/grit/contextual_tasks_extension_resources_map.h"', '#include "chrome/grit/contextual_tasks_extension_resources_map.h"\n#include "chrome/grit/foxium_start_resources_map.h"');
replace(manager, '  AddComponentResourceEntries(kComponentExtensionResources);', '  AddComponentResourceEntries(kComponentExtensionResources);\n  AddComponentResourceEntries(kFoxiumStartResources);');

if (existsSync(assetTarget)) {
  console.log('Updating existing Foxium Start resources');
} else {
  mkdirSync(assetTarget, { recursive: true });
}
cpSync(assetSource, assetTarget, { recursive: true });
writeFileSync(join(assetTarget, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(join(source, resourceRoot, 'foxium_start_resources.grd'), grd);
for (const [path, contents] of changes) writeFileSync(join(source, path), contents);
const patch = execFileSync('git', ['-C', source, 'diff', '--', ...changes.keys()], { encoding: 'utf8' });
if (patch) writeFileSync(join(product, 'source', '0020-bundled-start.patch'), patch);
console.log(JSON.stringify({ extensionId: id, version: manifest.version, files: files.length, resourceRoot: assetTarget }));
