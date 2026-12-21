# ELVANO REWARDS — setup

## Current status
This branch is the isolated development branch. The existing billing app is still localStorage-based, so do not treat it as multi-device/synced yet.

## Secure points foundation
1. Open the Supabase project for ELVANO STATION.
2. Open SQL Editor.
3. Run the complete contents of `supabase/rewards_security.sql`.
4. Register the owner's account through Supabase Auth.
5. Find that account's UUID in Authentication → Users.
6. In SQL Editor, run:
   `insert into public.elvano_admins(user_id) values ('UUID-AKUN-OWNER');`
7. Keep the service_role/secret key private. Only the publishable key belongs in browser configuration.

The SQL function awards points from completed paid rental duration:
- PS3: 2 points/hour
- PS4: 3 points/hour
- Steam Deck: 3 points/hour

The source_key must be a unique transaction identifier, preventing the same transaction from earning points twice. Only a registered Elvano admin can call the awarding function.

## Important integration note
Do not connect this function to the current browser-only billing flow until billing transactions are persisted in Supabase and admin/member identity is verified. The next implementation stage is authentication + synced transaction storage, then QR member card and redemption.
