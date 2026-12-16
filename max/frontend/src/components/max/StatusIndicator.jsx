import React from 'react';

/**
 * StatusIndicator
 * Shows 'listening', 'speaking', or 'thinking'.
 */
export const StatusIndicator = ({ status }) => {
  const getIcon = () => {
    switch (status) {
      case 'listening': return '🎙️';
      case 'speaking': return '🗣️';
      case 'thinking': return '🤔';
      default: return null;
    }
  };

  return (
    <div className="status-indicator">
      {getIcon()}
    </div>
  );
};
