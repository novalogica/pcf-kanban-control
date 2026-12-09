import * as React from "react";
import KanbanDropdown from "../dropdown/Dropdown";
import { BoardContext } from "../../context/board-context";
import { useContext } from "react";
import SearchBox from "../quick-filters/SearchBox";

const CommandBar = ({ showViews = true, showSearch = false }: { showViews?: boolean; showSearch?: boolean }) => {
  const { views, activeView, setActiveView } = useContext(BoardContext);

  return ( 
    <div className="kanban-commandar-bar">
      {showViews && (
        <KanbanDropdown 
          key="view-dropdown" 
          label="View by" 
          options={views} 
          selectedOption={activeView}
          onOptionSelected={setActiveView}/>
      )}
      {showSearch && <SearchBox />}
    </div>
  );
}

export default CommandBar;