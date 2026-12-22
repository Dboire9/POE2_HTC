import React from 'react';
import EngineLab from '../features/engine/EngineLab';
import ItemTabShell from '../features/engine/ItemActions';
import ModeTabs from '../features/engine/ModeTabs';
import { useItemCraft } from '../features/engine/useItemCraft';

/** The "I have an item" tab with its state, which `EngineLab` holds in the app. */
export const ItemActions: React.FC = () => <ItemTabShell it={useItemCraft()} />;

/** The lab under its tab bar, which `App` draws in the header. */
export const LabWithTabs: React.FC = () => <><ModeTabs /><EngineLab /></>;
