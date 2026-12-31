-- Revision 021
CREATE TABLE hackathons (
    id INTEGER NOT NULL IDENTITY, 
    created_by_faculty_id INTEGER NOT NULL, 
    title VARCHAR(200) NOT NULL, 
    organizer VARCHAR(200) NOT NULL, 
    description TEXT NOT NULL, 
    event_date DATETIME NOT NULL, 
    registration_deadline DATETIME NOT NULL, 
    venue VARCHAR(300) NOT NULL, 
    format VARCHAR(20) NOT NULL DEFAULT 'On-site', 
    audience TEXT NOT NULL DEFAULT '', 
    cash_prize INTEGER NULL, 
    grant_details VARCHAR(500) NOT NULL DEFAULT '', 
    support_details VARCHAR(1000) NOT NULL DEFAULT '', 
    max_team_size INTEGER NULL, 
    registration_fee INTEGER NULL, 
    expo_fee INTEGER NULL, 
    registration_url VARCHAR(1000) NOT NULL DEFAULT '', 
    problem_statements_url VARCHAR(1000) NOT NULL DEFAULT '', 
    event_website_url VARCHAR(1000) NOT NULL DEFAULT '', 
    contact_phone VARCHAR(40) NOT NULL DEFAULT '', 
    contact_email VARCHAR(254) NOT NULL DEFAULT '', 
    call_to_action VARCHAR(500) NOT NULL DEFAULT '', 
    publication_status VARCHAR(20) NOT NULL DEFAULT 'Draft', 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    updated_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_hackathons PRIMARY KEY (id), 
    CONSTRAINT fk_hackathons_created_by_faculty_id_faculty FOREIGN KEY(created_by_faculty_id) REFERENCES faculty (id)
);

GO

CREATE INDEX ix_hackathons_status_event_date ON hackathons (publication_status, event_date);

GO

CREATE INDEX ix_hackathons_created_by_faculty_id ON hackathons (created_by_faculty_id);
