/**
 * TechDesk DZ — Floating Shortcut Tooltip Component
 * Displays a floating hover/focus tooltip showing the action name and registered keyboard shortcut
 * with viewport collision detection, dark navy background, subtle shadow, and 250-350ms delay.
 * Never renders permanently visible badges inside buttons.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';

interface ShortcutTooltipProps {
  label: string;
  shortcut?: string | string[];
  description?: string;
  position?: 'top' | 'bottom' | 'left' | 'right' | 'auto';
  delay?: number;
  disabled?: boolean;
  children: React.ReactElement;
  className?: string;
}

/**
 * Format shortcut string for clean display, e.g. "Ctrl+F2" -> "Ctrl + F2"
 */
function formatShortcut(sc: string): string {
  if (!sc) return '';
  if (sc.includes(' + ')) return sc;
  return sc.replace(/\+/g, ' + ');
}

export const ShortcutTooltip: React.FC<ShortcutTooltipProps> = ({
  label,
  shortcut,
  description,
  position = 'auto',
  delay = 280, // 250-350ms responsive hover delay
  disabled = false,
  children,
  className = '',
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [coords, setCoords] = useState<{ x: number; y: number; effectivePos: string }>({
    x: 0,
    y: 0,
    effectivePos: 'top',
  });

  const targetRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Normalize shortcut list
  const shortcutList = Array.isArray(shortcut)
    ? shortcut.filter(Boolean)
    : shortcut
    ? [shortcut]
    : [];

  const hasShortcut = shortcutList.length > 0;

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const updatePosition = useCallback(() => {
    if (!targetRef.current) return;
    const rect = targetRef.current.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // Use actual measured dimension if tooltip exists in DOM, else sensible fallback
    const tooltipWidth = tooltipRef.current?.offsetWidth || 150;
    const tooltipHeight = tooltipRef.current?.offsetHeight || 32;
    const offset = 8;

    let pos = position;
    if (pos === 'auto' || pos === 'top') {
      if (rect.top >= tooltipHeight + offset) {
        pos = 'top';
      } else if (viewportHeight - rect.bottom >= tooltipHeight + offset) {
        pos = 'bottom';
      } else {
        pos = 'top';
      }
    }

    let x = rect.left + rect.width / 2 - tooltipWidth / 2;
    let y =
      pos === 'bottom'
        ? rect.bottom + offset
        : rect.top - tooltipHeight - offset;

    // Viewport collision clamping with 8px margin
    const padding = 8;
    if (x < padding) x = padding;
    if (x + tooltipWidth > viewportWidth - padding) {
      x = viewportWidth - tooltipWidth - padding;
    }
    if (y < padding) y = padding;
    if (y + tooltipHeight > viewportHeight - padding) {
      y = viewportHeight - tooltipHeight - padding;
    }

    setCoords({ x, y, effectivePos: pos });
  }, [position]);

  const showTooltip = useCallback(() => {
    // Only show tooltip if action has a valid label and a registered shortcut
    if (disabled || !label || !hasShortcut) return;
    clearTimer();
    timerRef.current = setTimeout(() => {
      updatePosition();
      setIsVisible(true);
    }, delay);
  }, [disabled, label, hasShortcut, clearTimer, delay, updatePosition]);

  const hideTooltip = useCallback(() => {
    clearTimer();
    setIsVisible(false);
  }, [clearTimer]);

  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  // Recalculate position as soon as tooltip mounts to get exact measured size
  useEffect(() => {
    if (isVisible) {
      updatePosition();
    }
  }, [isVisible, updatePosition]);

  // Auto-hide on window scroll or resize to prevent orphaned tooltips
  useEffect(() => {
    if (!isVisible) return;
    const handleScrollOrResize = () => {
      setIsVisible(false);
      clearTimer();
    };
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isVisible, clearTimer]);

  // If no shortcut registered, render child directly without tooltip
  if (!hasShortcut) {
    return children;
  }

  // Clone child with mouse, focus and keyboard handlers
  const child = React.isValidElement(children) ? (
    React.cloneElement(children as React.ReactElement<any>, {
      ref: (node: HTMLElement | null) => {
        targetRef.current = node;
        const { ref } = children as any;
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      },
      onMouseEnter: (e: React.MouseEvent) => {
        showTooltip();
        (children.props as any)?.onMouseEnter?.(e);
      },
      onMouseLeave: (e: React.MouseEvent) => {
        hideTooltip();
        (children.props as any)?.onMouseLeave?.(e);
      },
      onFocus: (e: React.FocusEvent) => {
        showTooltip();
        (children.props as any)?.onFocus?.(e);
      },
      onBlur: (e: React.FocusEvent) => {
        hideTooltip();
        (children.props as any)?.onBlur?.(e);
      },
      onClick: (e: React.MouseEvent) => {
        hideTooltip();
        (children.props as any)?.onClick?.(e);
      },
    })
  ) : (
    children
  );

  return (
    <>
      {child}
      {isVisible &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            style={{
              position: 'fixed',
              top: `${coords.y}px`,
              left: `${coords.x}px`,
              zIndex: 99999,
            }}
            className={`pointer-events-none transition-opacity duration-150 select-none ${className}`}
          >
            <div className="flex items-center gap-3 px-2.5 py-1.5 bg-[#0f172a]/95 text-slate-100 text-xs font-medium rounded-lg shadow-xl shadow-slate-950/40 border border-slate-700/80 backdrop-blur-md whitespace-nowrap">
              <span className="text-slate-200 font-medium">{label}</span>
              <div className="flex items-center gap-1">
                {shortcutList.map((sc, i) => (
                  <kbd
                    key={i}
                    className="inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-mono font-bold bg-slate-800 text-cyan-300 border border-slate-700 rounded shadow-xs tracking-wider"
                  >
                    {formatShortcut(sc)}
                  </kbd>
                ))}
              </div>
            </div>
            {description && (
              <div className="text-[10px] text-slate-400 font-normal mt-0.5 px-1 max-w-xs text-center truncate">
                {description}
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};

/**
 * Kept for backward compatibility if any legacy component imports it,
 * but renders nothing so permanent badges never appear inside buttons.
 */
export const ShortcutBadge: React.FC<{
  shortcut?: string;
  className?: string;
  variant?: string;
}> = () => null;
