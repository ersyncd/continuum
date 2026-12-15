# 0004 · Shared context access and conversation linking

Status: Accepted.

The existing project ID is the context ID across adapters. Connecting a conversation is a local user operation that assigns it to the existing source owner, an explicitly selected context, or a newly named context. One provider source cannot silently move to another context.

Context access gates MCP discovery, retrieval, feedback, and request exchange. It also gates Bridge context delivery and automatic ingestion. A separate conversation setting pauses automatic updates while allowing enabled consumers to retrieve earlier data. Existing projects remain available on upgrade, with automatic updates disabled until the user acts. Local database maintenance can still access records across both settings.

The browser observes supported rendered messages on linked chats. Browser access is restricted to chatgpt.com. An isolated script sends route information and checks for a linked, enabled source before reading any message content. ChatGPT composer insertion requires a user action. No network integration or provider API is required.

A missing-context question is stored with its initiating actor category. Only the other category may record its single explicit answer. The result remains in local storage and can be fetched through Bridge or MCP.
