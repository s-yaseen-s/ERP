# backend/app/plugin_loader.py
import importlib
import pkgutil
from pathlib import Path
from fastapi import FastAPI
import logging

logger = logging.getLogger(__name__)

def load_plugins(app: FastAPI):
    """Load all plugins from plugins directory"""
    plugins_path = Path(__file__).parent.parent / "plugins"
    
    if not plugins_path.exists():
        logger.warning(f"Plugins directory not found: {plugins_path}")
        return
    
    # Discover all plugin packages
    for finder, name, ispkg in pkgutil.iter_modules([str(plugins_path)]):
        if ispkg:
            try:
                plugin_module = importlib.import_module(f"plugins.{name}")
                
                # Check if plugin has register function
                if hasattr(plugin_module, 'register'):
                    logger.info(f"Registering plugin: {name}")
                    plugin_module.register(app)
                else:
                    logger.warning(f"Plugin {name} has no register function")
                    
            except Exception as e:
                logger.error(f"Failed to load plugin {name}: {e}")
                raise
    
    logger.info("All plugins loaded successfully")