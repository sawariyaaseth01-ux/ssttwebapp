ALTER TABLE wallet_private.settings ADD COLUMN IF NOT EXISTS terms_json text NOT NULL DEFAULT '';
ALTER TABLE wallet_private.settings ADD COLUMN IF NOT EXISTS safety_json text NOT NULL DEFAULT '';
ALTER TABLE wallet_private.settings ADD COLUMN IF NOT EXISTS notify_sound text NOT NULL DEFAULT 'chime';
