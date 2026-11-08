/**
 * TechDesk DZ — Keyboard Shortcut Context & React Hooks
 */

import React, { createContext, useContext, useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { shortcutRegistry, ShortcutDefinition, ActiveContext } from '../services/shortcutRegistry';

interface ShortcutContextType {
  activeContext: ActiveContext;
  setContext: (context: ActiveContext) => void;
  removeContext: (context: ActiveContext) => void;
  pushModalContext: () => () => void;
  registerShortcut: (shortcut: ShortcutDefinition) => () => void;
  registerManyShortcuts: (shortcuts: ShortcutDefinition[]) => () => void;
  allShortcuts: ShortcutDefinition[];
  isHelpModalOpen: boolean;
  setIsHelpModalOpen: (open: boolean) => void;
}

const ShortcutContext = createContext<ShortcutContextType | null>(null);

export const ShortcutProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeContext, setActiveContextState] = useState<ActiveContext>(shortcutRegistry.getCurrentContext());
  const [allShortcuts, setAllShortcuts] = useState<ShortcutDefinition[]>(shortcutRegistry.getAllShortcuts());
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = shortcutRegistry.subscribe(() => {
      const currentCtx = shortcutRegistry.getCurrentContext();
      setActiveContextState((prev) => (prev === currentCtx ? prev : currentCtx));

      const latestShortcuts = shortcutRegistry.getAllShortcuts();
      setAllShortcuts((prev) => {
        if (prev.length !== latestShortcuts.length) return latestShortcuts;
        
        // Quick shallow equality check for stable IDs
        const isSame = prev.every((s) => {
          const found = latestShortcuts.find(l => l.id === s.id);
          return found && found.key === s.key && found.context === s.context && found.disabled === s.disabled;
        });

        return isSame ? prev : latestShortcuts;
      });
    });
    return unsubscribe;
  }, []);

  const setContext = useCallback((context: ActiveContext) => {
    shortcutRegistry.setContext(context);
  }, []);

  const removeContext = useCallback((context: ActiveContext) => {
    shortcutRegistry.removeContext(context);
  }, []);

  const pushModalContext = useCallback(() => {
    return shortcutRegistry.pushModalContext();
  }, []);

  const registerShortcut = useCallback((shortcut: ShortcutDefinition) => {
    return shortcutRegistry.register(shortcut);
  }, []);

  const registerManyShortcuts = useCallback((shortcuts: ShortcutDefinition[]) => {
    return shortcutRegistry.registerMany(shortcuts);
  }, []);

  const value = useMemo(
    () => ({
      activeContext,
      setContext,
      removeContext,
      pushModalContext,
      registerShortcut,
      registerManyShortcuts,
      allShortcuts,
      isHelpModalOpen,
      setIsHelpModalOpen,
    }),
    [activeContext, allShortcuts, isHelpModalOpen, setContext, removeContext, pushModalContext, registerShortcut, registerManyShortcuts]
  );

  return <ShortcutContext.Provider value={value}>{children}</ShortcutContext.Provider>;
};

export const useShortcutContext = () => {
  const context = useContext(ShortcutContext);
  if (!context) {
    throw new Error('useShortcutContext must be used within a ShortcutProvider');
  }
  return context;
};

/**
 * Hook to register shortcuts inside a specific component or page.
 * Automatically cleans up on unmount without triggering infinite re-renders.
 */
export const usePageShortcuts = (
  contextName: ActiveContext,
  shortcuts: ShortcutDefinition[],
  deps: any[] = []
) => {
  const { setContext, removeContext, registerManyShortcuts } = useShortcutContext();
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;

  useEffect(() => {
    setContext(contextName);

    const stableShortcuts = shortcutsRef.current.map((s) => ({
      ...s,
      context: contextName,
      action: (e?: KeyboardEvent) => {
        const latest = shortcutsRef.current.find((item) => item.id === s.id);
        if (latest) {
          latest.action(e);
        } else {
          s.action(e);
        }
      },
    }));

    const unregister = registerManyShortcuts(stableShortcuts);

    return () => {
      unregister();
      removeContext(contextName);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextName, ...deps]);
};
