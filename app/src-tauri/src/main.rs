#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    salience_transport_spike::runtime::run();
}
