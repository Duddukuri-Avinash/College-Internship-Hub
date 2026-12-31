-- Revision 018
IF COL_LENGTH(N'dbo.students', N'about') IS NULL
BEGIN
    ALTER TABLE dbo.students ADD about TEXT NULL;
END;

GO

ALTER TABLE students ADD portfolio_semesters NVARCHAR(max) NOT NULL DEFAULT '[]';

GO

ALTER TABLE students ADD portfolio_education NVARCHAR(max) NOT NULL DEFAULT '[]';

GO

ALTER TABLE students ADD portfolio_projects NVARCHAR(max) NOT NULL DEFAULT '[]';

GO

ALTER TABLE students ADD portfolio_achievements NVARCHAR(max) NOT NULL DEFAULT '[]';

GO

ALTER TABLE dbo.students DROP CONSTRAINT IF EXISTS DF_students_portfolio_semesters;

GO

ALTER TABLE dbo.students DROP CONSTRAINT IF EXISTS DF_students_portfolio_education;

GO

ALTER TABLE dbo.students DROP CONSTRAINT IF EXISTS DF_students_portfolio_projects;

GO

ALTER TABLE dbo.students DROP CONSTRAINT IF EXISTS DF_students_portfolio_achievements;
