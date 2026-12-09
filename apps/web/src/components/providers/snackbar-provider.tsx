'use client';

import {
  chakra,
  createToaster,
  Flex,
  Portal,
  Toast,
  Toaster,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { createContext, useContext, useState, type ReactNode } from 'react';

type SnackbarSeverity = 'success' | 'info' | 'warning' | 'error';

export type SnackbarPlacement = 'top' | 'bottom-end';

interface SnackbarOptions {
  severity?: SnackbarSeverity;
  message: string;
  /** Pass null to keep the notification visible until dismissed. */
  autoHideDuration?: number | null;
  placement?: SnackbarPlacement;
  actionLabel?: string;
  onAction?: () => void;
  /** Runs when the user clicks anywhere on the toast body. */
  onClick?: () => void;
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
      onClick,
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
        meta: onClick ? { onClick } : undefined,
        action:
          actionLabel && onAction
            ? { label: actionLabel, onClick: onAction }
            : undefined,
      });
    },
    closeSnackbar() {
      toaster.dismiss();
      activityToaster.dismiss();
    },
  }));

  const stores = [
    {
      key: 'top',
      store: toaster,
      label: t('notifications'),
      shortcut: 'Alt+T',
    },
    {
      key: 'bottom-end',
      store: activityToaster,
      label: t('liveActivity'),
      shortcut: 'Alt+Shift+T',
    },
  ] as const;

  return (
    <SnackbarContext.Provider value={value}>
      {children}
      <Portal>
        {stores.map(({ key, store, label, shortcut }) => (
          <Toaster
            key={key}
            toaster={store}
            aria-label={label}
            aria-keyshortcuts={shortcut}
          >
            {(toast) => {
              const handleToastClick = (
                toast.meta as { onClick?: () => void } | undefined
              )?.onClick;
              const body = (
                <>
                  <Toast.Indicator />
                  <Toast.Description
                    minW="0"
                    overflowWrap="anywhere"
                    opacity={toast.type === 'success' ? '1' : undefined}
                  >
                    {toast.description}
                  </Toast.Description>
                </>
              );

              return (
                <Toast.Root
                  role={toast.type === 'error' ? 'alert' : 'status'}
                  width="max-content"
                  minW={
                    key === 'bottom-end'
                      ? 'min(260px, calc(100vw - 1.5rem))'
                      : undefined
                  }
                  maxW="min(calc(100vw - 1.5rem), 24rem)"
                  pe="9"
                  borderWidth="1px"
                  borderColor="border.emphasized"
                  css={{
                    '&[data-type=success]': {
                      bg: 'green.subtle',
                      color: 'green.fg',
                    },
                  }}
                >
                  {handleToastClick ? (
                    <chakra.button
                      type="button"
                      display="flex"
                      alignItems="flex-start"
                      gap="3"
                      flex="1"
                      minW="0"
                      textAlign="start"
                      cursor="pointer"
                      bg="transparent"
                      border="0"
                      p="0"
                      color="inherit"
                      font="inherit"
                      _hover={{ opacity: 0.9 }}
                      onClick={() => {
                        store.dismiss(toast.id);
                        handleToastClick();
                      }}
                    >
                      {body}
                    </chakra.button>
                  ) : (
                    <Flex align="flex-start" gap="3" flex="1" minW="0">
                      {body}
                    </Flex>
                  )}
                  {toast.action && (
                    <Toast.ActionTrigger>
                      {toast.action.label}
                    </Toast.ActionTrigger>
                  )}
                  <Toast.CloseTrigger aria-label={t('close')} />
                </Toast.Root>
              );
            }}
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
