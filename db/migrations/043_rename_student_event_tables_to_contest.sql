-- Revision 043
EXEC sp_rename N'dbo.student_event_attendance', N'student_contest_attendance';

GO

EXEC sp_rename N'dbo.student_event_reports', N'student_contest_reports';

GO

EXEC sp_rename N'dbo.student_event_post_branches', N'student_contest_post_branches';

GO

EXEC sp_rename N'dbo.student_event_posts', N'student_contest_posts';
