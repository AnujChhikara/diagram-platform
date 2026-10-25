# Paid team access

Apply migration `0013_team_plan_entitlements.sql` before deploying code that reads the new column. Production migration and deployment are complete (source `1644120`, Worker version `7f107706-8a57-40de-9b86-c24219d5fca2`).

Free remains the default. The Contact plan enables team workspaces and keeps the initial 20 new saves and 1,000 saved edits per day; higher limits are negotiated separately. Each participating account, including invited viewers/editors, needs an assigned plan whose `team_workspaces` flag is 1. Roles still determine which team operations that account may perform. Existing team data and membership remain intact when access is removed. Personal diagrams and personal sharing remain available.

An authorized operator activates an agreed Contact plan through `account_plan_assignments`; there is no public API or browser-controlled upgrade. After verifying the user's identity and agreed terms, bind the verified user ID to:

```sql
INSERT INTO account_plan_assignments (user_id, plan_id) VALUES (?, 'contact')
ON CONFLICT(user_id) DO UPDATE SET plan_id = excluded.plan_id;
```

Removing the assignment returns that account to Free. Assigning a different custom plan only enables teams if that plan explicitly has `team_workspaces = 1`. The migration preserves any existing Contact plan record rather than replacing it; inspect and enable its flag deliberately if it already exists. No real accounts were upgraded as part of implementation.

The browser's account summary caches the entitlement briefly; the server checks every protected operation independently. A stale UI cannot bypass a downgrade. Local MSW uses Free and denies team operations so local development does not falsely advertise free collaboration.
