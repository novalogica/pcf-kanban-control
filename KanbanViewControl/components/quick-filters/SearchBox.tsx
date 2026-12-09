import * as React from "react";
import { useContext, useEffect, useState } from "react";
import { BoardContext } from "../../context/board-context";
import { getStrings } from "../../lib/strings";

const SEARCH_DEBOUNCE_MS = 250;

/** "Search in all fields" box: shown in the quick filter toolbar or next to View by (searchBoxPosition). */
const SearchBox = () => {
  const { locale, searchKeyword, setSearchKeyword } = useContext(BoardContext);
  const strings = getStrings(locale);
  const [inputValue, setInputValue] = useState(searchKeyword);

  useEffect(() => {
    setInputValue(searchKeyword);
  }, [searchKeyword]);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearchKeyword(inputValue);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [inputValue, setSearchKeyword]);

  return (
    <div className="kanban-quick-filters-search">
      <input
        type="search"
        className="kanban-quick-filters-search-input"
        placeholder={strings.quickFiltersSearchPlaceholder}
        value={inputValue}
        onChange={(e) => setInputValue(e.target.value)}
        aria-label={strings.quickFiltersSearchAriaLabel}
      />
    </div>
  );
};

export default SearchBox;
