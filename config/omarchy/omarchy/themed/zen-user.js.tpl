// KUB-118: rendered by omarchy-theme-set-templates → ~/.local/state/omarchy/current/theme/zen-user.js,
// symlinked as <zen profile>/user.js (read at every start, never written by Zen).
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true); // enables chrome/userChrome.css
user_pref("browser.tabs.inTitlebar", 0);                                 // no CSD title bar / buttons under Hyprland
user_pref("zen.theme.accent-color", "{{ accent }}");                     // accent where CSS vars don't reach
user_pref("browser.tabs.unloadOnLowMemory", true);                       // unload old tabs when memory runs low; Zen checks only while it gets input
user_pref("browser.low_commit_space_threshold_percent", 15);             // at or below this % available; earlyoom kills at 5
user_pref("browser.tabs.min_inactive_duration_before_unload", 1800000);  // spare tabs used in the last 30 min
