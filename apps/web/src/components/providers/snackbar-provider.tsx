'use client';

import { createToaster, Portal, Toast, Toaster } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { createContext, useContext, useState, type ReactNode } from 'react';

type SnackbarSeverity = 'success' | 'info' | 'warning' | 'error';

interface SnackbarOptions {
  severity?: SnackbarSeverity;
  message: string;
  /** Pass null to keep the notification visible until dismissed. */
  autoHideDuration?: number | null;
  placement?: 'top' | 'bottom-end';
  actionLabel?: string;
  onAction?: () => void;
}

interface SnackbarContextValue {
  showSnackbar: (options: SnackbarOptions) => void;
  closeSnackbar: () => void;
}

const SnackbarContext = createContext<SnackbarContextValue | null>(null);

export function SnackbarProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('common');
  const [toaster] = useState(() =>
    createToaster({
      placement: 'top',
      pauseOnPageIdle: true,
    }),
  );
  const [activityToaster] = useState(() =>
    createToaster({
      placement: 'bottom-end',
      pauseOnPageIdle: true,
      hotkey: ['altKey', 'shiftKey', 'KeyT'],
    }),
  );
  const [value] = useState<SnackbarContextValue>(() => ({
    showSnackbar({
      severity = 'info',
      message,
      autoHideDuration,
      placement = 'top',
      actionLabel,
      onAction,
    }) {
      const duration =
        autoHideDuration === null ||
        (autoHideDuration === undefined && severity === 'error')
          ? Infinity
          : (autoHideDuration ?? 4000);
      const target = placement === 'bottom-end' ? activityToaster : toaster;
      target.remove();
      target.create({
        type: severity,
        description: message,
        duration,
        action:
          actionLabel && onAction
            ? {
                label: actionLabel,
                onClick: () => {
                  target.dismiss();
                  onAction();
                },
              }
            : undefined,
      });
    },
    closeSnackbar() {
      toaster.dismiss();
    },
  }));

  return (
    <SnackbarContext.Provider value={value}>
      {children}
      <Portal>
        {[toaster, activityToaster].map((store, index) => (
          <Toaster
            key={index === 0 ? 'top' : 'activity'}
            toaster={store}
            aria-label={t(index === 0 ? 'notifications' : 'liveActivity')}
            aria-keyshortcuts={index === 0 ? 'Alt+T' : 'Alt+Shift+T'}
          >
            {(toast) => (
              <Toast.Root
                role={toast.type === 'error' ? 'alert' : 'status'}
                width="max-content"
                maxW="min(100%, 24rem)"
                pe="9"
                css={{
                  '&[data-type=success]': {
                    bg: 'green.subtle',
                    color: 'green.fg',
                  },
                }}
              >
                <Toast.Indicator />
                <Toast.Description
                  minW="0"
                  overflowWrap="anywhere"
                  opacity={toast.type === 'success' ? '1' : undefined}
                >
                  {toast.description}
                </Toast.Description>
                {toast.action && (
                  <Toast.ActionTrigger>
                    {toast.action.label}
                  </Toast.ActionTrigger>
                )}
                <Toast.CloseTrigger aria-label={t('close')} />
              </Toast.Root>
            )}
          </Toaster>
        ))}
      </Portal>
    </SnackbarContext.Provider>
  );
}

export function useSnackbar() {
  const context = useContext(SnackbarContext);
  if (!context)
    throw new Error('useSnackbar must be used inside a SnackbarProvider.');
  return context;
}
