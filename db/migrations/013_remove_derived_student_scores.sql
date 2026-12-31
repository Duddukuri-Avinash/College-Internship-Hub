-- Revision 013
DECLARE @constraint_name sysname;
            DECLARE @sql nvarchar(max);
            SELECT @constraint_name = dc.name
            FROM sys.default_constraints AS dc
            INNER JOIN sys.columns AS c
                ON c.default_object_id = dc.object_id
            INNER JOIN sys.tables AS t
                ON t.object_id = c.object_id
            WHERE t.name = N'students' AND c.name = N'profile_completion';
            IF @constraint_name IS NOT NULL
            BEGIN
                SET @sql = N'ALTER TABLE dbo.students DROP CONSTRAINT ' + QUOTENAME(@constraint_name);
                EXEC sys.sp_executesql @sql;
            END;;

GO

DECLARE @constraint_name sysname;
            DECLARE @sql nvarchar(max);
            SELECT @constraint_name = dc.name
            FROM sys.default_constraints AS dc
            INNER JOIN sys.columns AS c
                ON c.default_object_id = dc.object_id
            INNER JOIN sys.tables AS t
                ON t.object_id = c.object_id
            WHERE t.name = N'students' AND c.name = N'readiness_score';
            IF @constraint_name IS NOT NULL
            BEGIN
                SET @sql = N'ALTER TABLE dbo.students DROP CONSTRAINT ' + QUOTENAME(@constraint_name);
                EXEC sys.sp_executesql @sql;
            END;;

GO

ALTER TABLE students DROP COLUMN profile_completion;

GO

ALTER TABLE students DROP COLUMN readiness_score;
