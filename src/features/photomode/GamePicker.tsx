import { SearchPicker } from "../../components/SearchPicker/SearchPicker";
import { useGameOptions, type GameChoice } from "./games";
export function GamePicker({
  value,
  change,
  disabled = false,
}: {
  value: GameChoice;
  change: (game: GameChoice) => void;
  disabled?: boolean;
}) {
  const query = useGameOptions();
  const games = query.data?.games || [];
  return (
    <>
      <SearchPicker
        label="Game"
        value={value.name}
        options={games.map((g) => ({ id: g.id, label: g.name }))}
        disabled={disabled}
        input={(name) => change({ name, confirmed: false })}
        change={(option) => {
          const g = games.find((g) => g.id === option.id);
          if (g)
            change({
              name: g.name,
              id: g.id.startsWith("ranking:") ? undefined : g.id,
              confirmed: true,
            });
        }}
        create={(name) => change({ name, confirmed: true })}
        loading={query.isPending}
        error={query.isError ? "Couldn’t load games" : undefined}
        retry={() => void query.refetch()}
      />
      {query.data?.rankingsAvailable === false ? (
        <small role="status">
          Rankings unavailable{" "}
          <button type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </small>
      ) : null}
    </>
  );
}
