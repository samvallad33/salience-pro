//! Each build keeps its own Keychain slot: a test or sandbox copy on the same Mac never reads or
//! overwrites the installed app's keys, and the installed app keeps the slot it always had.
use salience_transport_spike::keychain_service;

#[test]
fn the_installed_app_keeps_its_slot_and_every_other_build_gets_its_own() {
    assert_eq!(keychain_service("com.salience.pro"), "com.salience.pro.ai");
    assert_eq!(
        keychain_service("com.salience.pro.test"),
        "com.salience.pro.test.ai"
    );
    assert_eq!(
        keychain_service("com.salience.pro.sandbox"),
        "com.salience.pro.sandbox.ai"
    );
    assert_ne!(
        keychain_service("com.salience.pro.test"),
        keychain_service("com.salience.pro")
    );
}
