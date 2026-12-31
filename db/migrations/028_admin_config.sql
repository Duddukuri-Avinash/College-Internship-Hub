-- Revision 028
CREATE TABLE admin_config (
    config_key VARCHAR(50) NOT NULL, 
    config_value NTEXT NOT NULL, 
    updated_by_user_id INTEGER NULL, 
    updated_at DATETIME NOT NULL, 
    CONSTRAINT pk_admin_config PRIMARY KEY (config_key), 
    CONSTRAINT fk_admin_config_updated_by_user_id FOREIGN KEY(updated_by_user_id) REFERENCES users (id)
);
