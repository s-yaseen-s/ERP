# backend/app/excel_engine.py
from typing import List, Dict, Any, Optional
from openpyxl import load_workbook, Workbook
from openpyxl.worksheet.worksheet import Worksheet
from io import BytesIO
from fastapi import UploadFile
from sqlalchemy import Column, Integer, String, JSON
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.models.base import BaseModel
from pydantic import BaseModel as PydanticBaseModel
import logging

logger = logging.getLogger(__name__)

class ImportTemplate(BaseModel):
    """Template for storing column mappings"""
    
    __tablename__ = "import_templates"
    
    name = Column(String(100), nullable=False)
    entity_type = Column(String(50), nullable=False, index=True)
    column_mappings = Column(JSON, nullable=False)  # {"excel_col": "field_name"}
    user_id = Column(Integer, nullable=True)

class ImportResult(PydanticBaseModel):
    """Result of import operation"""
    success: bool
    total_rows: int
    imported_rows: int
    errors: List[Dict[str, Any]] = []

class ExcelEngine:
    """Generic Excel import/export engine"""
    
    @staticmethod
    async def read_excel(file: UploadFile) -> List[Dict[str, Any]]:
        """Read Excel file and return list of rows as dicts"""
        content = await file.read()
        wb = load_workbook(BytesIO(content))
        ws = wb.active
        
        # Get headers from first row, normalised
        headers = [
            cell.value.strip() if isinstance(cell.value, str) else cell.value
            for cell in ws[1]
        ]

        rows = []
        for row in ws.iter_rows(min_row=2, values_only=True):
            if all(v is None or str(v).strip() == '' for v in row):
                continue
            row_dict = {}
            for idx, value in enumerate(row):
                if idx < len(headers) and headers[idx] is not None:
                    row_dict[headers[idx]] = value
            rows.append(row_dict)

        return rows
    
    @staticmethod
    async def import_data(
        file: UploadFile,
        mapping: Dict[str, str],
        model_class,
        session: AsyncSession,
        validator_func=None,
        transform_func=None
    ) -> ImportResult:
        """
        Generic import with validation and error handling
        
        Args:
            file: Uploaded Excel file
            mapping: Dict mapping Excel column names to model field names
            model_class: SQLAlchemy model class
            session: Database session
            validator_func: Optional function to validate each row
            transform_func: Optional function to transform row data
        """
        try:
            rows = await ExcelEngine.read_excel(file)
            
            result = ImportResult(
                success=False,
                total_rows=len(rows),
                imported_rows=0,
                errors=[]
            )
            
            for idx, row in enumerate(rows, start=2):  # Start from 2 (Excel row number)
                try:
                    # Map columns
                    mapped_data = {}
                    for excel_col, field_name in mapping.items():
                        if excel_col in row:
                            mapped_data[field_name] = row[excel_col]
                    
                    # Apply transform if provided
                    if transform_func:
                        mapped_data = transform_func(mapped_data)
                    
                    # Validate if validator provided
                    if validator_func:
                        validation_errors = validator_func(mapped_data)
                        if validation_errors:
                            result.errors.append({
                                'row': idx,
                                'errors': validation_errors
                            })
                            continue
                    
                    # Create model instance
                    instance = model_class(**mapped_data)
                    session.add(instance)
                    result.imported_rows += 1
                    
                except Exception as e:
                    result.errors.append({
                        'row': idx,
                        'errors': [str(e)]
                    })
            
            # Commit if no errors, rollback otherwise
            if result.errors:
                await session.rollback()
                result.success = False
            else:
                await session.commit()
                result.success = True
            
            return result
            
        except Exception as e:
            await session.rollback()
            logger.error(f"Import failed: {e}")
            return ImportResult(
                success=False,
                total_rows=0,
                imported_rows=0,
                errors=[{'row': 0, 'errors': [str(e)]}]
            )
    
    @staticmethod
    async def export_data(
        data: List[Dict[str, Any]],
        columns: List[str],
        headers: Optional[Dict[str, str]] = None
    ) -> BytesIO:
        """
        Export data to Excel
        
        Args:
            data: List of dictionaries
            columns: List of column keys to export
            headers: Optional dict mapping column keys to display names
        """
        wb = Workbook()
        ws = wb.active
        
        # Write headers
        display_headers = headers or {col: col for col in columns}
        ws.append([display_headers.get(col, col) for col in columns])
        
        # Write data
        for row in data:
            ws.append([row.get(col) for col in columns])
        
        # Save to BytesIO
        output = BytesIO()
        wb.save(output)
        output.seek(0)
        return output
    
    @staticmethod
    async def save_template(
        session: AsyncSession,
        name: str,
        entity_type: str,
        mappings: Dict[str, str],
        user_id: Optional[int] = None
    ) -> ImportTemplate:
        """Save column mapping template"""
        template = ImportTemplate(
            name=name,
            entity_type=entity_type,
            column_mappings=mappings,
            user_id=user_id
        )
        session.add(template)
        await session.commit()
        await session.refresh(template)
        return template
    
    @staticmethod
    async def get_templates(
        session: AsyncSession,
        entity_type: Optional[str] = None
    ) -> List[ImportTemplate]:
        """Get saved templates"""
        query = select(ImportTemplate).where(ImportTemplate.is_deleted == False)
        if entity_type:
            query = query.where(ImportTemplate.entity_type == entity_type)
        
        result = await session.execute(query)
        return result.scalars().all()