from sqlalchemy import Column, Integer, String, DateTime, JSON
from datetime import datetime
from app.database import Base


class VideoRecreationProject(Base):
    __tablename__ = "recreation_projects"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False, default="Untitled Recreation")
    status = Column(String, nullable=False, default="Draft")  # Draft, Analysed, Matched, Completed, Failed
    reference_video = Column(JSON, nullable=True)
    user_clips = Column(JSON, nullable=False, default=list)
    analysis = Column(JSON, nullable=True)
    timeline = Column(JSON, nullable=False, default=list)
    settings = Column(JSON, nullable=False, default=dict)
    output_video_url = Column(String, nullable=True)
    output_duration = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

