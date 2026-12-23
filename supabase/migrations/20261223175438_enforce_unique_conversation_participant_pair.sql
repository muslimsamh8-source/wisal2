-- Prevent duplicate direct conversations regardless of participant ordering.
-- Existing rows were checked for duplicate pairs before this index was added.
create unique index if not exists conversations_unique_participant_pair_idx
on public.conversations (
  least(user_one, user_two),
  greatest(user_one, user_two)
)
where user_one is not null and user_two is not null;
