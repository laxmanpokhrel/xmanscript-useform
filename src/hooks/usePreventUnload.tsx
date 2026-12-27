import * as React from 'react';

// Asks the user before leaving or reloading the page while `hasUnsavedChanges` is true
export default function usePreventUnload(hasUnsavedChanges: boolean) {
  React.useEffect(() => {
    if (!hasUnsavedChanges) return undefined;

    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = 'You have unsaved changes. Are you sure you want to leave this page?';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedChanges]);
}
