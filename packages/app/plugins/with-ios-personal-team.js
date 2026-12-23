const { withEntitlementsPlist } = require("expo/config-plugins");

// expo-notifications enables APNs automatically. A Personal Team can only
// sign the local preview without this entitlement. Keep local notifications.
module.exports = function withIosPersonalTeam(config) {
  return withEntitlementsPlist(config, (mod) => {
    delete mod.modResults["aps-environment"];
    return mod;
  });
};
