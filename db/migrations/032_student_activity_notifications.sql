-- Revision 032
ALTER TABLE students ADD activity_interests NVARCHAR(max) NULL;

GO

ALTER TABLE student_activity_posts ADD share_contact_phone BIT NOT NULL DEFAULT 0;

GO

ALTER TABLE student_activity_posts ADD share_contact_email BIT NOT NULL DEFAULT 0;
