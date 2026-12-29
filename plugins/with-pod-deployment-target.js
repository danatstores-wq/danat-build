const { withPodfile } = require("@expo/config-plugins");

const MARKER = "# Danat Build: keep every CocoaPods target compatible with Xcode 27.";

module.exports = function withPodDeploymentTarget(config) {
  return withPodfile(config, config => {
    if (config.modResults.contents.includes(MARKER)) return config;

    const hook = "post_install do |installer|";
    if (!config.modResults.contents.includes(hook)) {
      throw new Error("Danat Build Podfile is missing the React Native post_install hook.");
    }

    const compatibility = `
  ${MARKER}
  installer.pods_project.targets.each do |target|
    target.build_configurations.each do |build_configuration|
      deployment_target = build_configuration.build_settings["IPHONEOS_DEPLOYMENT_TARGET"]
      if deployment_target && deployment_target.to_f < 15.0
        build_configuration.build_settings["IPHONEOS_DEPLOYMENT_TARGET"] = "15.0"
      end
    end
  end
`;

    config.modResults.contents = config.modResults.contents.replace(
      hook,
      hook + compatibility
    );
    return config;
  });
};
