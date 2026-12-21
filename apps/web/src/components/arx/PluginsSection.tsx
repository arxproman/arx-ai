import { McpServerConfig, type EnvironmentId } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import * as Schema from "effect/Schema";
import { useEffect, useState } from "react";

import { formatEnvironmentQueryError } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { SettingsRow, SettingsSection } from "../settings/settingsLayout";

const CATALOG_URL = "https://raw.githubusercontent.com/maddixmhn/arx-plugins/main/plugins.json";

const Catalog = Schema.Struct({
  plugins: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      title: Schema.String,
      description: Schema.String,
      transport: McpServerConfig.fields.transport,
    }),
  ),
});
const decodeCatalog = Schema.decodeUnknownPromise(Catalog);
type Plugin = (typeof Catalog.Type)["plugins"][number];

interface PluginsProps {
  readonly environmentId: EnvironmentId;
  readonly configs: Readonly<Record<string, McpServerConfig>>;
  readonly canEdit: boolean;
}

export function PluginsSection(props: PluginsProps) {
  const [attempt, setAttempt] = useState(0);
  return <PluginList key={attempt} {...props} onRetry={() => setAttempt(attempt + 1)} />;
}

function PluginList({
  environmentId,
  configs,
  canEdit,
  onRetry,
}: PluginsProps & { readonly onRetry: () => void }) {
  const gt = useGT();
  const m = useMessages();
  const save = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [plugins, setPlugins] = useState<ReadonlyArray<Plugin> | "failed" | null>(null);
  const [installing, setInstalling] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the list is a public file outside the app server, read once each time the section opens
  useEffect(() => {
    const controller = new AbortController();
    fetch(CATALOG_URL, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(decodeCatalog)
      .then(
        (catalog) => setPlugins(catalog.plugins),
        () => {
          if (!controller.signal.aborted) setPlugins("failed");
        },
      );
    return () => controller.abort();
  }, []);

  const install = async (plugin: Plugin) => {
    setInstalling(plugin.name);
    const result = await save({
      environmentId,
      input: {
        patch: { mcpServers: { [plugin.name]: { enabled: true, transport: plugin.transport } } },
      },
    });
    setInstalling(null);
    toastManager.add(
      result._tag === "Failure"
        ? {
            type: "error",
            title: gt`Couldn't install ${{ plugin: plugin.title }}`,
            description: formatEnvironmentQueryError(result.cause, m),
          }
        : { type: "success", title: gt`Installed ${{ plugin: plugin.title }}` },
    );
  };

  return (
    <SettingsSection id="plugins" title={gt`Plugins`}>
      {plugins === null ? <SettingsRow title={<T>Loading plugins…</T>} role="status" /> : null}
      {plugins === "failed" ? (
        <SettingsRow
          title={<T>Couldn't load plugins</T>}
          control={
            <Button size="sm" variant="outline" onClick={onRetry}>
              <T>Try again</T>
            </Button>
          }
        />
      ) : null}
      {plugins !== null && plugins !== "failed"
        ? plugins.map((plugin) => {
            const installed = Object.hasOwn(configs, plugin.name);
            return (
              <SettingsRow
                key={plugin.name}
                title={plugin.title}
                description={
                  <>
                    {plugin.description}
                    <span className="block break-all font-mono text-xs">
                      {plugin.transport.type === "stdio"
                        ? [plugin.transport.command, ...plugin.transport.args].join(" ")
                        : plugin.transport.url}
                    </span>
                  </>
                }
                control={
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canEdit || installed || installing !== null}
                    aria-label={
                      installed
                        ? gt`${{ plugin: plugin.title }} is installed`
                        : gt`Install ${{ plugin: plugin.title }}`
                    }
                    onClick={() => void install(plugin)}
                  >
                    {installed ? <T>Installed</T> : <T>Install</T>}
                  </Button>
                }
              />
            );
          })
        : null}
    </SettingsSection>
  );
}
