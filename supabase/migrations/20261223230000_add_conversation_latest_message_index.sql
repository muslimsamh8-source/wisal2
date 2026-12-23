-- Support per-conversation latest-message lookups without scanning and sorting long histories.
create index if not exists messages_conversation_created_at_idx
on public.messages (conversation_id, created_at desc);
