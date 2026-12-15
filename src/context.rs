use serde::{Deserialize, Serialize};
use std::fmt;

pub const MAX_MESSAGES: usize = 500;
pub const MAX_CONTENT_BYTES: usize = 16 * 1024;

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Provider {
    #[default]
    Chatgpt,
    Gemini,
    Deepseek,
}

impl Provider {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Chatgpt => "chatgpt",
            Self::Gemini => "gemini",
            Self::Deepseek => "deepseek",
        }
    }
}

pub fn source_url(provider: &str, source_id: &str) -> Option<String> {
    let prefix = match provider {
        "chatgpt" => "https://chatgpt.com/c/",
        "gemini" => "https://gemini.google.com/app/",
        "deepseek" => "https://chat.deepseek.com/a/chat/s/",
        _ => return None,
    };
    source_id_valid(source_id).then(|| format!("{prefix}{source_id}"))
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    User,
    Assistant,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::User => "user",
            Self::Assistant => "assistant",
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ResponseState {
    #[default]
    Unknown,
    Streaming,
}

impl ResponseState {
    pub fn is_unknown(self) -> bool {
        matches!(self, Self::Unknown)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Unknown => "unknown",
            Self::Streaming => "streaming",
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Message {
    pub source_id: Option<String>,
    pub role: Role,
    pub content: String,
    pub original_at_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "response_state_unknown")]
    pub response_state: ResponseState,
}

fn response_state_unknown(state: &ResponseState) -> bool {
    state.is_unknown()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Capture {
    pub project_id: String,
    pub provider: Provider,
    pub source_id: String,
    pub partial: bool,
    pub title: Option<String>,
    pub messages: Vec<Message>,
}

#[derive(Serialize)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
}

#[derive(Serialize)]
pub struct Ingestion {
    pub conversation_id: i64,
    pub seen: usize,
    pub new_versions: usize,
    pub ambiguous_messages: usize,
}

#[derive(Debug)]
pub enum Error {
    Invalid(&'static str),
    Conflict(&'static str),
    Storage(rusqlite::Error),
}

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        Self::Storage(error)
    }
}

impl fmt::Display for Error {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Invalid(message) | Self::Conflict(message) => formatter.write_str(message),
            Self::Storage(_) => formatter.write_str("storage operation failed"),
        }
    }
}

impl std::error::Error for Error {}

pub fn check_project_id(id: &str) -> Result<(), Error> {
    if id.len() == 32
        && id
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
    {
        Ok(())
    } else {
        Err(Error::Invalid("invalid project ID"))
    }
}

pub fn source_id_valid(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

impl Capture {
    pub fn validate(&self) -> Result<(), Error> {
        check_project_id(&self.project_id)?;
        if !source_id_valid(&self.source_id)
            || self.messages.is_empty()
            || self.messages.len() > MAX_MESSAGES
        {
            return Err(Error::Invalid("invalid source ID or message count"));
        }
        if self.title.as_ref().is_some_and(|title| {
            title.trim().is_empty() || title.len() > 240 || title.chars().any(char::is_control)
        }) {
            return Err(Error::Invalid("invalid conversation title"));
        }
        let mut ids = std::collections::HashSet::new();
        for message in &self.messages {
            if let Some(id) = &message.source_id
                && (!source_id_valid(id) || !ids.insert(id))
            {
                return Err(Error::Invalid("invalid or repeated source message ID"));
            }
            if message.content.trim().is_empty()
                || message.content.len() > MAX_CONTENT_BYTES
                || message.content.contains('\0')
                || message.original_at_ms.is_some_and(|value| value < 0)
            {
                return Err(Error::Invalid("invalid message content or timestamp"));
            }
            if matches!(message.role, Role::User) && !message.response_state.is_unknown() {
                return Err(Error::Invalid(
                    "response state requires an assistant message",
                ));
            }
        }
        Ok(())
    }
}
