-- Revision 006
CREATE TABLE roadmap_snapshots (
    id INTEGER NOT NULL IDENTITY, 
    market VARCHAR(80) NOT NULL, 
    month VARCHAR(7) NOT NULL, 
    roadmaps NVARCHAR(max) NOT NULL, 
    sources NVARCHAR(max) NOT NULL, 
    updated_at DATETIME NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_roadmap_snapshot_market_month UNIQUE (market, month)
);

GO

CREATE INDEX ix_roadmap_snapshots_id ON roadmap_snapshots (id);
