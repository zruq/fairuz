import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import type { ComponentPropsWithoutRef } from 'react';
import { mergeBaseUiClassName } from './cn.ts';

export const TabsRoot = BaseTabs.Root;

export function TabsList({ className, ...props }: ComponentPropsWithoutRef<typeof BaseTabs.List>) {
  return (
    <BaseTabs.List
      className={mergeBaseUiClassName('inline-flex shrink-0 items-center gap-0.5', className)}
      {...props}
    />
  );
}

export function TabsTab({ className, ...props }: ComponentPropsWithoutRef<typeof BaseTabs.Tab>) {
  return <BaseTabs.Tab className={mergeBaseUiClassName('fairuz-tab', className)} {...props} />;
}

export function TabsPanel({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof BaseTabs.Panel>) {
  return <BaseTabs.Panel className={mergeBaseUiClassName('outline-none', className)} {...props} />;
}
