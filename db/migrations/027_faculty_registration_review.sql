-- Revision 027
ALTER TABLE faculty ADD registration_status VARCHAR(30) NULL;

GO

ALTER TABLE faculty ADD registration_note VARCHAR(2000) NULL;

GO

ALTER TABLE faculty ADD reviewed_at DATETIME NULL;
