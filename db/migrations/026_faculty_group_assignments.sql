-- Revision 026
CREATE TABLE faculty_group_assignments (
    faculty_id INTEGER NOT NULL, 
    branch_code VARCHAR(20) NOT NULL, 
    year INTEGER NOT NULL, 
    section_name VARCHAR(10) NOT NULL, 
    CONSTRAINT pk_faculty_group_assignments PRIMARY KEY (faculty_id, branch_code, year, section_name), 
    CONSTRAINT fk_faculty_group_assignments_faculty_id FOREIGN KEY(faculty_id) REFERENCES faculty (id), 
    CONSTRAINT ck_faculty_group_assignments_year CHECK (year IN (1, 2, 3, 4)), 
    CONSTRAINT ck_faculty_group_assignments_section CHECK (LEN(LTRIM(RTRIM(section_name))) > 0)
);
