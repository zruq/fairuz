import { createFileRoute } from '@tanstack/react-router';
import { PluginPageView } from '../plugins/plugin-page.tsx';

export const Route = createFileRoute('/plugin/$pluginId')({
  component: function PluginRoute() {
    return <PluginPageView pluginId={Route.useParams().pluginId} />;
  },
});
