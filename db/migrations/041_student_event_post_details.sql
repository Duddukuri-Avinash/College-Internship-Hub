-- Revision 041
ALTER TABLE student_event_posts ADD description NVARCHAR(4000) NULL;

GO

ALTER TABLE student_event_posts ADD rounds NVARCHAR(2000) NULL;

GO

ALTER TABLE student_event_posts ADD prizes NVARCHAR(1000) NULL;

GO

ALTER TABLE student_event_posts ADD venue NVARCHAR(250) NULL;

GO

ALTER TABLE student_event_posts ADD team_size NVARCHAR(100) NULL;

GO

ALTER TABLE student_event_posts ADD organizer_name NVARCHAR(180) NULL;
