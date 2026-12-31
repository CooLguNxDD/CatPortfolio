/** One project in the story: its moving picture beside its words. */

import { ProjectWords, type ProjectWordsProps } from "@/components/project/ProjectWords"
import { ProjectScene, sceneAccent } from "@/visuals/ProjectScene"

export function ProjectStation(props: ProjectWordsProps) {
  const { fish, open } = props
  return (
    <article id={`project-${fish.slug}`} data-slug={fish.slug} data-open={open} className="station" style={sceneAccent(fish.species)}>
      <div className="station-stage"><ProjectScene fish={fish} /></div>
      <ProjectWords {...props} />
    </article>
  )
}
