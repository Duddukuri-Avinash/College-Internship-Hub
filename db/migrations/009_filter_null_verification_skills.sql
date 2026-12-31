-- Revision 009
DROP INDEX ix_verifications_student_skill ON verifications;

GO

CREATE UNIQUE INDEX ix_verifications_student_skill ON verifications (student_id, skill) WHERE skill IS NOT NULL;
