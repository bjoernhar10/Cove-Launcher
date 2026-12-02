//! The computer's battery for the TV mode's status bar (handhelds, laptops).
//! No battery, or one that can't be read, is `None`; never an error.

use crate::models::PowerStatus;

/// Reads the battery now. Blocking (files or a short process), so callers run it off the runtime.
pub fn read() -> Option<PowerStatus> {
    #[cfg(target_os = "linux")]
    {
        linux(std::path::Path::new("/sys/class/power_supply"))
    }
    #[cfg(windows)]
    {
        windows()
    }
    #[cfg(target_os = "macos")]
    {
        macos()
    }
    #[cfg(not(any(target_os = "linux", windows, target_os = "macos")))]
    {
        None
    }
}

/// The system battery in `/sys/class/power_supply`: type `Battery`, not a device's
/// own (controllers and mice have `scope` = `Device`).
#[cfg(any(target_os = "linux", test))]
fn linux(root: &std::path::Path) -> Option<PowerStatus> {
    let read = |dir: &std::path::Path, name: &str| {
        std::fs::read_to_string(dir.join(name))
            .ok()
            .map(|text| text.trim().to_owned())
    };
    let mut dirs: Vec<_> = std::fs::read_dir(root)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .collect();
    dirs.sort();
    dirs.into_iter().find_map(|dir| {
        if read(&dir, "type").as_deref() != Some("Battery") {
            return None;
        }
        if read(&dir, "scope").is_some_and(|scope| scope.eq_ignore_ascii_case("device")) {
            return None;
        }
        let percent = read(&dir, "capacity")?.parse::<u8>().ok()?.min(100);
        let status = read(&dir, "status").unwrap_or_default();
        Some(PowerStatus {
            percent,
            charging: status != "Discharging",
        })
    })
}

#[cfg(windows)]
fn windows() -> Option<PowerStatus> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "$b = Get-CimInstance Win32_Battery | Select-Object -First 1; if ($b) { \"$($b.EstimatedChargeRemaining) $($b.BatteryStatus)\" }",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    windows_parse(&String::from_utf8_lossy(&output.stdout))
}

/// `"<percent> <BatteryStatus>"`; status 1 is "discharging", everything else is on power.
#[cfg(any(windows, test))]
fn windows_parse(text: &str) -> Option<PowerStatus> {
    let mut parts = text.split_whitespace();
    let percent = parts.next()?.parse::<u8>().ok()?.min(100);
    let status = parts.next().and_then(|s| s.parse::<u8>().ok()).unwrap_or(1);
    Some(PowerStatus {
        percent,
        charging: status != 1,
    })
}

#[cfg(target_os = "macos")]
fn macos() -> Option<PowerStatus> {
    let output = std::process::Command::new("pmset")
        .args(["-g", "batt"])
        .output()
        .ok()?;
    macos_parse(&String::from_utf8_lossy(&output.stdout))
}

/// `pmset -g batt`: "… -InternalBattery-0 (id=…)\t85%; charging; …".
#[cfg(any(target_os = "macos", test))]
fn macos_parse(text: &str) -> Option<PowerStatus> {
    let line = text.lines().find(|line| line.contains("InternalBattery"))?;
    let percent_end = line.find('%')?;
    let start = line[..percent_end]
        .rfind(|c: char| !c.is_ascii_digit())
        .map_or(0, |i| i + 1);
    let percent = line[start..percent_end].parse::<u8>().ok()?.min(100);
    let state = line[percent_end..].to_ascii_lowercase();
    Some(PowerStatus {
        percent,
        charging: !state.contains("discharging"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn supply(root: &std::path::Path, name: &str, files: &[(&str, &str)]) {
        let dir = root.join(name);
        std::fs::create_dir_all(&dir).unwrap();
        for (file, text) in files {
            std::fs::write(dir.join(file), format!("{text}\n")).unwrap();
        }
    }

    #[test]
    fn linux_takes_the_system_battery_not_a_controller() {
        let tmp = tempfile::tempdir().unwrap();
        supply(tmp.path(), "AC", &[("type", "Mains"), ("online", "1")]);
        supply(
            tmp.path(),
            "AAA_controller",
            &[("type", "Battery"), ("scope", "Device"), ("capacity", "20")],
        );
        supply(
            tmp.path(),
            "BAT1",
            &[
                ("type", "Battery"),
                ("capacity", "76"),
                ("status", "Discharging"),
            ],
        );
        assert_eq!(
            linux(tmp.path()),
            Some(PowerStatus {
                percent: 76,
                charging: false
            })
        );
    }

    #[test]
    fn linux_without_a_battery_is_none() {
        let tmp = tempfile::tempdir().unwrap();
        supply(tmp.path(), "AC", &[("type", "Mains")]);
        assert_eq!(linux(tmp.path()), None);
        assert_eq!(linux(&tmp.path().join("missing")), None);
    }

    #[test]
    fn windows_and_macos_output() {
        assert_eq!(
            windows_parse("54 2\r\n"),
            Some(PowerStatus {
                percent: 54,
                charging: true
            })
        );
        assert_eq!(windows_parse(""), None);
        let pmset = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1234)\t85%; discharging; 4:10 remaining present: true\n";
        assert_eq!(
            macos_parse(pmset),
            Some(PowerStatus {
                percent: 85,
                charging: false
            })
        );
        assert_eq!(macos_parse("Now drawing from 'AC Power'\n"), None);
    }
}
