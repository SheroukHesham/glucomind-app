const { withProjectBuildGradle } = require("@expo/config-plugins");

module.exports = (config, { bom }) =>
  withProjectBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes("firebase: [")) {
      c.modResults.contents += `
project.ext {
  set('react-native', [versions: [firebase: [bom: "${bom}"]]])
}
`;
    }
    return c;
  });
