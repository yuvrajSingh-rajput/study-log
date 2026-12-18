-- Mark default leisure subjects as LEISURE on upgrade when they still carry the migration default.
UPDATE "Subject"
SET "kind" = 'LEISURE'
WHERE LOWER("name") IN ('chess', 'games') AND "kind" = 'STUDY';
