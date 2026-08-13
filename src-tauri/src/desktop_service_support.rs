use serde::Deserialize;
use std::time::Duration;

const READY_PREFIX: &str = "SHICAI_DESKTOP_READY ";

#[derive(Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReadyMessage {
    pub(crate) port: u16,
    pub(crate) protocol_version: u32,
}

pub(crate) fn env_number(name: &str, default: usize, min: usize, max: usize) -> usize {
    std::env::var(name)
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(default)
        .clamp(min, max)
}

pub(crate) fn env_duration(name: &str, default: u64, min: u64, max: u64) -> Duration {
    Duration::from_millis(
        std::env::var(name)
            .ok()
            .and_then(|value| value.parse().ok())
            .unwrap_or(default)
            .clamp(min, max),
    )
}

pub(crate) fn random_access_password() -> std::io::Result<String> {
    let mut bytes = [0_u8; 32];
    getrandom::getrandom(&mut bytes)
        .map_err(|error| std::io::Error::other(format!("无法生成桌面访问密钥：{error}")))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

pub(crate) fn parse_ready_message(line: &str) -> Option<Result<ReadyMessage, serde_json::Error>> {
    line.strip_prefix(READY_PREFIX).map(serde_json::from_str)
}

#[cfg(test)]
mod tests {
    use super::{parse_ready_message, ReadyMessage};

    #[test]
    fn parses_desktop_ready_message() {
        let message =
            parse_ready_message(r#"SHICAI_DESKTOP_READY {"port":4174,"protocolVersion":1}"#)
                .expect("ready prefix")
                .expect("ready payload");
        assert_eq!(message, ReadyMessage { port: 4174, protocol_version: 1 });
    }

    #[test]
    fn ignores_regular_sidecar_output() {
        assert!(parse_ready_message("desktop service started").is_none());
    }
}
