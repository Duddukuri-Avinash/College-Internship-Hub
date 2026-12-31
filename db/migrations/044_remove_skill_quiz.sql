-- Revision 044
DELETE FROM verifications WHERE method = 'quiz';

GO

DROP INDEX ix_skill_quiz_attempts_skill ON skill_quiz_attempts;

GO

DROP INDEX ix_skill_quiz_attempts_user_id ON skill_quiz_attempts;

GO

DROP TABLE skill_quiz_cooldowns;

GO

DROP TABLE skill_quiz_attempts;

GO

DROP INDEX ix_skill_question_banks_skill ON skill_question_banks;

GO

DROP TABLE skill_question_banks;
