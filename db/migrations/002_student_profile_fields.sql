-- Revision 002
ALTER TABLE students ADD branch VARCHAR(120) NOT NULL DEFAULT 'Unassigned';

GO

ALTER TABLE students ADD skills NVARCHAR(max) NOT NULL DEFAULT '[]';

GO

ALTER TABLE students ADD programming_languages NVARCHAR(max) NOT NULL DEFAULT '[]';

GO

ALTER TABLE students ADD tools NVARCHAR(max) NOT NULL DEFAULT '[]';

GO

ALTER TABLE students ADD certifications NVARCHAR(max) NOT NULL DEFAULT '[]';

GO

ALTER TABLE students ADD linked_in VARCHAR(500) NULL;

GO

ALTER TABLE students ADD github VARCHAR(500) NULL;

GO

ALTER TABLE students ADD preferred_domain VARCHAR(150) NULL;

GO

ALTER TABLE students ADD preferred_mode VARCHAR(40) NULL;

GO

ALTER TABLE students ADD preferred_location VARCHAR(150) NULL;
