-- Revision 012
ALTER TABLE notifications ADD student_roll_number VARCHAR(30) NULL;

GO

UPDATE n
        SET student_roll_number = s.roll_number
        FROM dbo.notifications AS n
        INNER JOIN dbo.students AS s ON s.user_id = n.user_id
        WHERE n.student_roll_number IS NULL;
