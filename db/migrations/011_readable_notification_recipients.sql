-- Revision 011
CREATE VIEW dbo.vw_notifications_with_recipient
        AS
        SELECT n.id,
               n.user_id,
               u.role AS recipient_role,
               s.roll_number AS student_roll_number,
               n.type,
               n.category,
               n.title,
               n.message,
               n.link,
               n.is_read,
               n.read_at,
               n.created_at
        FROM dbo.notifications AS n
        LEFT JOIN dbo.users AS u ON u.id = n.user_id
        LEFT JOIN dbo.students AS s ON s.user_id = u.id;
