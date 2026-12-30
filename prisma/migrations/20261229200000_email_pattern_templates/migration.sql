-- Map legacy EmailPattern keys to {token} templates
UPDATE "EmailPattern" SET pattern = '{fn}.{ln}' WHERE pattern = 'first.last';
UPDATE "EmailPattern" SET pattern = '{fn}{ln}' WHERE pattern = 'firstlast';
UPDATE "EmailPattern" SET pattern = '{fi}{ln}' WHERE pattern = 'flast';
UPDATE "EmailPattern" SET pattern = '{fi}.{ln}' WHERE pattern = 'f.last';
UPDATE "EmailPattern" SET pattern = '{fn}' WHERE pattern = 'first';
UPDATE "EmailPattern" SET pattern = '{ln}' WHERE pattern = 'last';
UPDATE "EmailPattern" SET pattern = '{fn}{li}' WHERE pattern = 'firstl';
UPDATE "EmailPattern" SET pattern = '{fn}.{li}' WHERE pattern = 'first.l';
UPDATE "EmailPattern" SET pattern = '{ln}{fn}' WHERE pattern = 'lastfirst';
UPDATE "EmailPattern" SET pattern = '{ln}.{fn}' WHERE pattern = 'last.first';
UPDATE "EmailPattern" SET pattern = '{ln}{fi}' WHERE pattern = 'lastf';
UPDATE "EmailPattern" SET pattern = '{ln}.{fi}' WHERE pattern = 'last.f';
UPDATE "EmailPattern" SET pattern = '{fn}_{ln}' WHERE pattern = 'first_last';
UPDATE "EmailPattern" SET pattern = '{fn}-{ln}' WHERE pattern = 'first-last';
UPDATE "EmailPattern" SET pattern = '{fi}{li}' WHERE pattern = 'fl';