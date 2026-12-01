-- Meetware POS — Sucursales: cada sucursal manda su foto a un relevo en internet y la matriz la lee.
-- Claves y estado del envío: solo los maneja services/branchSync.js; settings:get no los entrega
-- a la pantalla y settings:save no los cambia (ver settingsService.publicGet).
INSERT OR IGNORE INTO settings (key, value) VALUES ('sync_url', '');
INSERT OR IGNORE INTO settings (key, value) VALUES ('sync_branch_key', '');
INSERT OR IGNORE INTO settings (key, value) VALUES ('sync_admin_key', '');
INSERT OR IGNORE INTO settings (key, value) VALUES ('sync_last_try_at', '');
INSERT OR IGNORE INTO settings (key, value) VALUES ('sync_last_ok_at', '');
INSERT OR IGNORE INTO settings (key, value) VALUES ('sync_last_error', '');
