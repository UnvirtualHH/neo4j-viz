import { type Component, createSignal, onSettled, Show } from "solid-js";
import AppContextProvider from "./AppContext";
import CypherEditor from "./components/editor/CypherEditor";
import Graph from "./components/Graph";
import BottomNav from "./components/layout/BottomNav";
import QueryResultDialog from "./components/layout/items/QueryResults";
import { emptyGraph, type GraphData } from "./graph/model";
import { restoreNeo4jConnection } from "./store/connection";

const App: Component = () => {
  const [graphData, setGraphData] = createSignal<GraphData>(emptyGraph());
  const [queryResultData, setQueryResultData] = createSignal<
    Record<string, unknown>[]
  >([]);
  const [queryColumns, setQueryColumns] = createSignal<PropertyKey[]>([]);
  const [showQueryResult, setShowQueryResult] = createSignal(false);

  onSettled(() => {
    restoreNeo4jConnection();
  });

  return (
    <AppContextProvider>
      <div class="relative w-screen h-screen overflow-hidden">
        <Graph data={graphData()} />
        <CypherEditor
          onQueryResult={(result) => {
            if (result.isGraphLike) {
              setGraphData(result.graph);
            }

            const isTabular =
              result.tableRows?.length && result.columns?.length;
            if (isTabular && !result.isGraphLike) {
              setQueryResultData(result.tableRows ?? []);
              setQueryColumns(result.columns ?? []);
              setShowQueryResult(true);
            } else {
              setShowQueryResult(false);
            }
          }}
        />
        <Show when={showQueryResult()}>
          <QueryResultDialog
            data={queryResultData()}
            columns={queryColumns()}
            onClose={() => setShowQueryResult(false)}
          />
        </Show>
        <BottomNav />
      </div>
    </AppContextProvider>
  );
};

export default App;
