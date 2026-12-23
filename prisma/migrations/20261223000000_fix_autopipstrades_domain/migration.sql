-- Correct the previously seeded support email default without touching
-- admin-customised values. Only rows still holding the exact old default are
-- migrated; any other address (including a custom address on the old domain)
-- is preserved.
UPDATE "AppSetting"
SET "value" = 'support@autopipstrades.com'
WHERE lower(trim("value")) = 'support@autopipsmarkets.com';
