import * as React from "react";
import KanbanDropdown from "../dropdown/Dropdown";
import { BoardContext } from "../../context/board-context";
import { useContext } from "react";
import SearchBox from "../quick-filters/SearchBox";
import { getStrings } from "../../lib/strings";

const CommandBar = ({ showViews = true, showSearch = false }: { showViews?: boolean; showSearch?: boolean }) => {
  const { locale, views, activeView, setActiveView } = useContext(BoardContext);

  return ( 
    <div className="kanban-commandar-bar">
      {showViews && (
        <KanbanDropdown 
          key="view-dropdown" 
          label={getStrings(locale).viewByLabel}
          placeholder={getStrings(locale).selectOption}
          
          options={views} 
          selectedOption={activeView}
          onOptionSelected={setActiveView}/>
      )}
      {showSearch && <SearchBox />}
    </div>
  );
}

export default CommandBar;