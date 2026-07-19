use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{State, WebviewWindow};
use thiserror::Error;

const PROTOCOL: &str = "aether.alpha.ipc";
const VERSION: u8 = 1;
const MAX_PACKET_BYTES: usize = 65_536;
const DEFAULT_SOCKET_PATH: &str = "/run/aetheros/aether-ipcd.sock";
const CLIENT_NAME: &str = "aether-hub";
const CLIENT_VERSION: &str = env!("CARGO_PKG_VERSION");

static REQUEST_SEQUENCE: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "method", content = "params")]
pub enum Phase1Request {
    #[serde(rename = "system.health")]
    SystemHealth(EmptyParams),
    #[serde(rename = "demo.start")]
    DemoStart(EmptyParams),
    #[serde(rename = "goal.create")]
    GoalCreate(GoalCreateParams),
    #[serde(rename = "goal.list")]
    GoalList(GoalListParams),
    #[serde(rename = "goal.get")]
    GoalGet(GoalIdParams),
    #[serde(rename = "goal.detail")]
    GoalDetail(GoalIdParams),
    #[serde(rename = "goal.compile")]
    GoalCompile(GoalIdParams),
    #[serde(rename = "goal.run")]
    GoalRun(GoalIdParams),
    #[serde(rename = "goal.cancel")]
    GoalCancel(GoalCancelParams),
    #[serde(rename = "event.poll")]
    EventPoll(EventPollParams),
    #[serde(rename = "task.list")]
    TaskList(GoalIdParams),
    #[serde(rename = "agent.list")]
    AgentList(GoalIdParams),
    #[serde(rename = "artifact.list")]
    ArtifactList(GoalIdParams),
    #[serde(rename = "workspace.get")]
    WorkspaceGet(GoalIdParams),
    #[serde(rename = "memory.list")]
    MemoryList(MemoryListParams),
    #[serde(rename = "memory.get")]
    MemoryGet(MemoryGetParams),
    #[serde(rename = "capability.list")]
    CapabilityList(EmptyParams),
    #[serde(rename = "approval.list")]
    ApprovalList(ApprovalListParams),
    #[serde(rename = "approval.simulateDecision")]
    ApprovalSimulateDecision(ApprovalSimulateDecisionParams),
    #[serde(rename = "model.list")]
    ModelList(EmptyParams),
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct EmptyParams {}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GoalCreateParams {
    intent: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GoalListParams {
    limit: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    cursor: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GoalIdParams {
    goal_id: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GoalCancelParams {
    goal_id: String,
    reason: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EventPollParams {
    goal_id: String,
    after_sequence: u64,
    limit: u16,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemoryListParams {
    limit: u8,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemoryGetParams {
    address: String,
    goal_id: String,
    agent_id: String,
    purpose: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApprovalListParams {
    #[serde(skip_serializing_if = "Option::is_none")]
    goal_id: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApprovalSimulateDecisionParams {
    approval_id: String,
    outcome: SimulatedOutcome,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SimulatedOutcome {
    Approved,
    Rejected,
}

impl Phase1Request {
    fn method(&self) -> &'static str {
        match self {
            Self::SystemHealth(_) => "system.health",
            Self::DemoStart(_) => "demo.start",
            Self::GoalCreate(_) => "goal.create",
            Self::GoalList(_) => "goal.list",
            Self::GoalGet(_) => "goal.get",
            Self::GoalDetail(_) => "goal.detail",
            Self::GoalCompile(_) => "goal.compile",
            Self::GoalRun(_) => "goal.run",
            Self::GoalCancel(_) => "goal.cancel",
            Self::EventPoll(_) => "event.poll",
            Self::TaskList(_) => "task.list",
            Self::AgentList(_) => "agent.list",
            Self::ArtifactList(_) => "artifact.list",
            Self::WorkspaceGet(_) => "workspace.get",
            Self::MemoryList(_) => "memory.list",
            Self::MemoryGet(_) => "memory.get",
            Self::CapabilityList(_) => "capability.list",
            Self::ApprovalList(_) => "approval.list",
            Self::ApprovalSimulateDecision(_) => "approval.simulateDecision",
            Self::ModelList(_) => "model.list",
        }
    }

    fn params(&self) -> Result<Value, BridgeError> {
        let value = match self {
            Self::SystemHealth(value)
            | Self::DemoStart(value)
            | Self::CapabilityList(value)
            | Self::ModelList(value) => serde_json::to_value(value),
            Self::GoalCreate(value) => serde_json::to_value(value),
            Self::GoalList(value) => serde_json::to_value(value),
            Self::GoalGet(value)
            | Self::GoalDetail(value)
            | Self::GoalCompile(value)
            | Self::GoalRun(value)
            | Self::TaskList(value)
            | Self::AgentList(value)
            | Self::ArtifactList(value)
            | Self::WorkspaceGet(value) => serde_json::to_value(value),
            Self::GoalCancel(value) => serde_json::to_value(value),
            Self::EventPoll(value) => serde_json::to_value(value),
            Self::MemoryList(value) => serde_json::to_value(value),
            Self::MemoryGet(value) => serde_json::to_value(value),
            Self::ApprovalList(value) => serde_json::to_value(value),
            Self::ApprovalSimulateDecision(value) => serde_json::to_value(value),
        };
        value.map_err(|error| BridgeError::internal("serialize_request", error.to_string()))
    }

    fn validate(&self) -> Result<(), BridgeError> {
        match self {
            Self::GoalCreate(params) => validate_text("intent", &params.intent, 20_000),
            Self::GoalList(params) => {
                if !(1..=50).contains(&params.limit) {
                    return Err(BridgeError::invalid(
                        "goal list limit must be between 1 and 50",
                    ));
                }
                validate_optional_id(params.cursor.as_deref())
            }
            Self::GoalGet(params)
            | Self::GoalDetail(params)
            | Self::GoalCompile(params)
            | Self::GoalRun(params)
            | Self::TaskList(params)
            | Self::AgentList(params)
            | Self::ArtifactList(params)
            | Self::WorkspaceGet(params) => validate_id(&params.goal_id),
            Self::GoalCancel(params) => {
                validate_id(&params.goal_id)?;
                validate_text("reason", &params.reason, 1_000)
            }
            Self::EventPoll(params) => {
                validate_id(&params.goal_id)?;
                if !(1..=250).contains(&params.limit) {
                    return Err(BridgeError::invalid(
                        "event poll limit must be between 1 and 250",
                    ));
                }
                Ok(())
            }
            Self::MemoryList(params) => {
                if !(1..=100).contains(&params.limit) {
                    return Err(BridgeError::invalid(
                        "memory list limit must be between 1 and 100",
                    ));
                }
                Ok(())
            }
            Self::MemoryGet(params) => {
                validate_text("address", &params.address, 2_048)?;
                validate_id(&params.goal_id)?;
                validate_id(&params.agent_id)?;
                validate_text("purpose", &params.purpose, 1_000)
            }
            Self::ApprovalList(params) => validate_optional_id(params.goal_id.as_deref()),
            Self::ApprovalSimulateDecision(params) => {
                validate_id(&params.approval_id)?;
                if let Some(reason) = &params.reason {
                    validate_text("reason", reason, 1_000)?;
                }
                Ok(())
            }
            Self::SystemHealth(_)
            | Self::DemoStart(_)
            | Self::CapabilityList(_)
            | Self::ModelList(_) => Ok(()),
        }
    }
}

#[derive(Debug)]
pub struct BridgeState {
    socket_path: PathBuf,
}

impl BridgeState {
    pub fn for_runtime() -> Self {
        #[cfg(debug_assertions)]
        let socket_path = std::env::var_os("AETHER_IPC_SOCKET")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(DEFAULT_SOCKET_PATH));
        #[cfg(not(debug_assertions))]
        let socket_path = PathBuf::from(DEFAULT_SOCKET_PATH);

        Self { socket_path }
    }
}

#[derive(Debug, Error, Serialize)]
#[error("{message}")]
#[serde(rename_all = "camelCase")]
pub struct BridgeError {
    code: String,
    message: String,
    details: Map<String, Value>,
}

impl BridgeError {
    fn invalid(message: impl Into<String>) -> Self {
        Self {
            code: "invalid_request".into(),
            message: message.into(),
            details: Map::new(),
        }
    }

    fn internal(stage: &str, message: impl Into<String>) -> Self {
        let mut details = Map::new();
        details.insert("stage".into(), Value::String(stage.into()));
        Self {
            code: "desktop_bridge_error".into(),
            message: message.into(),
            details,
        }
    }
}

#[tauri::command]
pub async fn phase1_invoke(
    window: WebviewWindow,
    state: State<'_, BridgeState>,
    request: Phase1Request,
) -> Result<Value, BridgeError> {
    if window.label() != "main" {
        return Err(BridgeError::invalid(
            "the Phase 1 bridge is restricted to the main Hub window",
        ));
    }
    request.validate()?;
    let socket_path = state.socket_path.clone();
    tauri::async_runtime::spawn_blocking(move || invoke_on_socket(socket_path, request))
        .await
        .map_err(|error| BridgeError::internal("join", error.to_string()))?
}

#[cfg(unix)]
fn invoke_on_socket(socket_path: PathBuf, request: Phase1Request) -> Result<Value, BridgeError> {
    use nix::sys::socket::{
        AddressFamily, SockFlag, SockType, UnixAddr, connect, setsockopt, socket, sockopt,
    };
    use nix::sys::time::{TimeVal, TimeValLike};
    use std::os::fd::AsRawFd;

    let socket = socket(
        AddressFamily::Unix,
        SockType::SeqPacket,
        SockFlag::SOCK_CLOEXEC,
        None,
    )
    .map_err(|error| BridgeError::internal("socket", error.to_string()))?;
    let timeout = TimeVal::seconds(5);
    setsockopt(&socket, sockopt::ReceiveTimeout, &timeout)
        .map_err(|error| BridgeError::internal("receive_timeout", error.to_string()))?;
    setsockopt(&socket, sockopt::SendTimeout, &timeout)
        .map_err(|error| BridgeError::internal("send_timeout", error.to_string()))?;
    let address = UnixAddr::new(&socket_path)
        .map_err(|error| BridgeError::internal("socket_address", error.to_string()))?;
    connect(socket.as_raw_fd(), &address)
        .map_err(|error| BridgeError::internal("connect", error.to_string()))?;

    let base_id = next_request_id();
    let hello_id = format!("{base_id}:hello");
    let hello = WireRequest {
        protocol: PROTOCOL,
        version: VERSION,
        request_id: &hello_id,
        method: "alpha.hello",
        params: json!({
            "clientName": CLIENT_NAME,
            "clientVersion": CLIENT_VERSION,
            "supportedVersions": [VERSION]
        }),
    };
    let hello_result = exchange(socket.as_raw_fd(), &hello)?;
    validate_hello(&hello_result)?;

    let operation_id = format!("{base_id}:request");
    let operation = WireRequest {
        protocol: PROTOCOL,
        version: VERSION,
        request_id: &operation_id,
        method: request.method(),
        params: request.params()?,
    };
    exchange(socket.as_raw_fd(), &operation)
}

#[cfg(not(unix))]
fn invoke_on_socket(_socket_path: PathBuf, _request: Phase1Request) -> Result<Value, BridgeError> {
    Err(BridgeError::internal(
        "platform",
        "the packaged Phase 1 bridge is supported only inside the AetherOS Linux guest",
    ))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WireRequest<'a> {
    protocol: &'static str,
    version: u8,
    request_id: &'a str,
    method: &'a str,
    params: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WireResponse {
    protocol: String,
    version: u8,
    request_id: String,
    ok: bool,
    #[serde(default)]
    result: Option<Value>,
    #[serde(default)]
    error: Option<WireError>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WireError {
    code: String,
    message: String,
    details: Map<String, Value>,
}

#[cfg(unix)]
fn exchange(fd: std::os::fd::RawFd, request: &WireRequest<'_>) -> Result<Value, BridgeError> {
    use nix::sys::socket::{MsgFlags, recv, send};

    let encoded = serde_json::to_vec(request)
        .map_err(|error| BridgeError::internal("encode", error.to_string()))?;
    if encoded.len() > MAX_PACKET_BYTES {
        return Err(BridgeError::invalid(
            "the request exceeds the Phase 1 packet limit",
        ));
    }
    let written = send(fd, &encoded, MsgFlags::MSG_EOR | MsgFlags::MSG_NOSIGNAL)
        .map_err(|error| BridgeError::internal("send", error.to_string()))?;
    if written != encoded.len() {
        return Err(BridgeError::internal(
            "send",
            "partial SOCK_SEQPACKET write",
        ));
    }

    let mut buffer = vec![0_u8; MAX_PACKET_BYTES + 1];
    let received = recv(fd, &mut buffer, MsgFlags::MSG_TRUNC)
        .map_err(|error| BridgeError::internal("receive", error.to_string()))?;
    if received == 0 {
        return Err(BridgeError::internal(
            "receive",
            "the IPC service closed the connection",
        ));
    }
    if received > MAX_PACKET_BYTES {
        return Err(BridgeError::internal(
            "receive",
            "the IPC response exceeds the packet limit",
        ));
    }
    let response: WireResponse = serde_json::from_slice(&buffer[..received])
        .map_err(|error| BridgeError::internal("decode", error.to_string()))?;
    if response.protocol != PROTOCOL
        || response.version != VERSION
        || response.request_id != request.request_id
    {
        return Err(BridgeError::internal(
            "correlation",
            "the IPC response protocol, version, or request id did not match",
        ));
    }

    match (response.ok, response.result, response.error) {
        (true, Some(result), None) => Ok(result),
        (false, None, Some(error)) => Err(BridgeError {
            code: error.code,
            message: error.message,
            details: error.details,
        }),
        _ => Err(BridgeError::internal(
            "decode",
            "the IPC response did not contain exactly one result or error",
        )),
    }
}

fn validate_hello(value: &Value) -> Result<(), BridgeError> {
    let selected_version = value.get("selectedVersion").and_then(Value::as_u64);
    let mode = value.get("mode").and_then(Value::as_str);
    let transport = value.get("transport").and_then(Value::as_str);
    if selected_version != Some(VERSION.into())
        || mode != Some("phase1-alpha-non-authoritative")
        || transport != Some("unix-seqpacket")
    {
        return Err(BridgeError::internal(
            "hello",
            "the IPC server did not negotiate the Phase 1 non-authoritative protocol",
        ));
    }
    Ok(())
}

fn next_request_id() -> String {
    let sequence = REQUEST_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    format!("hub-{}-{sequence}", std::process::id())
}

fn validate_text(field: &str, value: &str, max_chars: usize) -> Result<(), BridgeError> {
    let length = value.trim().chars().count();
    if length == 0 || length > max_chars {
        return Err(BridgeError::invalid(format!(
            "{field} must contain between 1 and {max_chars} characters"
        )));
    }
    Ok(())
}

fn validate_optional_id(value: Option<&str>) -> Result<(), BridgeError> {
    if let Some(value) = value {
        validate_id(value)?;
    }
    Ok(())
}

fn validate_id(value: &str) -> Result<(), BridgeError> {
    let valid = (3..=128).contains(&value.len())
        && value.bytes().enumerate().all(|(index, byte)| {
            byte.is_ascii_alphanumeric() || (index > 0 && matches!(byte, b'.' | b'_' | b':' | b'-'))
        });
    if valid {
        Ok(())
    } else {
        Err(BridgeError::invalid(
            "an identifier did not match the Phase 1 contract",
        ))
    }
}
