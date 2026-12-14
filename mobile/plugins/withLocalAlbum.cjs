const fs = require('node:fs/promises');
const path = require('node:path');
const { AndroidConfig, CodeGenerator, withAndroidManifest, withAppDelegate } = require('expo/config-plugins');

// This folder contains both the private images and their location index.
const folder = 'duoquest-photos-v1';
const exclude = `<exclude domain="file" path="${folder}" />`;
const rules = {
  fullBackupContent: {
    name: 'duoquest_album_backup',
    xml: `<full-backup-content>
  ${exclude}
</full-backup-content>`,
  },
  dataExtractionRules: {
    name: 'duoquest_album_transfer',
    xml: `<data-extraction-rules>
  <cloud-backup>
    ${exclude}
  </cloud-backup>
  <device-transfer>
    ${exclude}
  </device-transfer>
</data-extraction-rules>`,
  },
};

module.exports = function withLocalAlbum(config) {
  config = withAndroidManifest(config, async mod => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults).$;
    const dir = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    for (const [attribute, { name, xml }] of Object.entries(rules)) {
      const key = 'android:' + attribute;
      const reference = '@xml/' + name;
      if (app[key] && app[key] !== reference) {
        throw new Error(`Merge the album exclusion with existing ${key} rules before prebuilding.`);
      }
      app[key] = reference;
      if (!mod.modRequest.introspect) {
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, name + '.xml'), xml + '\n');
      }
    }
    return mod;
  });

  return withAppDelegate(config, mod => {
    const delegate = mod.modResults;
    if (delegate.language !== 'swift') throw new Error('The local album requires a Swift AppDelegate.');
    if (!/^\s*(?:internal )?import Foundation\s*$/m.test(delegate.contents)) {
      delegate.contents = 'import Foundation\n' + delegate.contents;
    }
    // Apply to the app-managed folder before React Native starts, including
    // when the folder already exists from a previous launch.
    delegate.contents = CodeGenerator.mergeContents({
      src: delegate.contents,
      tag: 'duoquest-local-album',
      anchor: /^\s*let delegate = ReactNativeDelegate\(\)/,
      offset: 0,
      comment: '//',
      newSrc: `    do {
      let files = FileManager.default
      let documents = try files.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      var album = documents.appendingPathComponent("${folder}", isDirectory: true)
      try files.createDirectory(at: album, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try album.setResourceValues(values)
    } catch {
      NSLog("DuoQuest could not exclude the local album from backup.")
    }`,
    }).contents;
    return mod;
  });
};
