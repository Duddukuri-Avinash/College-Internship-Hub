-- Revision 019
IF COL_LENGTH(N'dbo.students', N'about') IS NULL
BEGIN
    ALTER TABLE dbo.students ADD about TEXT NULL;
END;
