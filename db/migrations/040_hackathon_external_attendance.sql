-- Revision 040
CREATE TABLE hackathon_external_attendance (
    id INTEGER NOT NULL IDENTITY, 
    hackathon_id INTEGER NOT NULL, 
    full_name NVARCHAR(200) NOT NULL, 
    college_name NVARCHAR(300) NOT NULL, 
    department NVARCHAR(200) NULL, 
    year_of_study NVARCHAR(50) NULL, 
    team_name NVARCHAR(200) NULL, 
    marked_by_user_id INTEGER NOT NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_hackathon_external_attendance PRIMARY KEY (id), 
    CONSTRAINT fk_hackathon_external_attendance_hackathon_id FOREIGN KEY(hackathon_id) REFERENCES hackathons (id) ON DELETE CASCADE, 
    CONSTRAINT fk_hackathon_external_attendance_marked_by_user_id FOREIGN KEY(marked_by_user_id) REFERENCES users (id)
);

GO

CREATE INDEX ix_hackathon_external_attendance_hackathon_college ON hackathon_external_attendance (hackathon_id, college_name);
