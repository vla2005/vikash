const { IOSConfig, withXcodeProject } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const targetName = 'VoiceEntryControl';
const intentName = 'OpenVoiceEntryIntent.swift';
const applePayIntentName = 'RecordApplePayPurchaseIntent.swift';
const widgetName = 'VoiceEntryControl.swift';
const plistName = 'Info.plist';

module.exports = function withVoiceEntryControl(config) {
  return withXcodeProject(config, result => {
    const project = result.modResults;
    const directory = path.join(result.modRequest.platformProjectRoot, targetName);
    const templates = path.join(__dirname, '../modules/vikash-voice-entry/ios/control');
    fs.mkdirSync(directory, { recursive: true });
    for (const fileName of [intentName, applePayIntentName, widgetName, plistName]) {
      fs.copyFileSync(path.join(templates, fileName), path.join(directory, fileName));
    }

    const app = project.getFirstTarget();
    const rootGroup = project.getFirstProject().firstProject.mainGroup;
    project.addSourceFile(`${targetName}/${applePayIntentName}`, { target: app.uuid }, rootGroup);
    if (project.findTargetKey(`"${targetName}"`)) return result;

    // node-xcode adds the dependency only if these sections already exist.
    const objects = project.hash.project.objects;
    objects.PBXContainerItemProxy ??= {};
    objects.PBXTargetDependency ??= {};
    const extension = project.addTarget(
      targetName,
      'app_extension',
      targetName,
      `${result.ios.bundleIdentifier}.voice-entry`,
    );
    const configurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
      project,
      extension.pbxNativeTarget.buildConfigurationList,
    );
    for (const [, { buildSettings }] of configurations) {
      Object.assign(buildSettings, {
        APPLICATION_EXTENSION_API_ONLY: 'YES',
        CURRENT_PROJECT_VERSION: result.ios.buildNumber || '1',
        INFOPLIST_FILE: `${targetName}/${plistName}`,
        IPHONEOS_DEPLOYMENT_TARGET: '18.0',
        MARKETING_VERSION: result.version || '1.0.0',
        SDKROOT: 'iphoneos',
        SWIFT_ACTIVE_COMPILATION_CONDITIONS: '"$(inherited) VOICE_ENTRY_EXTENSION"',
        SWIFT_VERSION: '5.0',
        TARGETED_DEVICE_FAMILY: `"${IOSConfig.DeviceFamily.getDeviceFamilies(result).join(',')}"`,
      });
    }

    project.addBuildPhase([], 'PBXSourcesBuildPhase', 'Sources', extension.uuid);
    project.addSourceFile(`${targetName}/${widgetName}`, { target: extension.uuid }, rootGroup);
    const intent = project.addSourceFile(`${targetName}/${intentName}`, { target: app.uuid }, rootGroup);
    const extensionIntent = { ...intent, target: extension.uuid, uuid: project.generateUuid() };
    project.addToPbxBuildFileSection(extensionIntent);
    project.addToPbxSourcesBuildPhase(extensionIntent);

    return result;
  });
};
