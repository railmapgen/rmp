import { fireEvent, screen } from '@testing-library/react';
import { MultiDirectedGraph } from 'graphology';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EdgeAttributes, GraphAttributes, NodeAttributes } from '../../../../constants/constants';
import { LinePathType, LineStyleType } from '../../../../constants/lines';
import { StationType } from '../../../../constants/stations';
import { render } from '../../../../test-utils';
import { linePaths } from '../lines';
import { RayGuidedPathAttributes } from './ray-guided';

const AttrsComponent = linePaths[LinePathType.RayGuided].attrsComponent;

const addRayGuidedEdge = (
    graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>,
    id: string,
    attrs: RayGuidedPathAttributes
) => {
    graph.addDirectedEdgeWithKey(id, 'stn_a', 'stn_b', {
        visible: true,
        zIndex: 0,
        type: LinePathType.RayGuided,
        [LinePathType.RayGuided]: attrs,
        style: LineStyleType.SingleColor,
        reconcileId: '',
        parallelIndex: -1,
    });
};

describe('RayGuided path attributes', () => {
    beforeEach(() => {
        const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
        graph.addNode('stn_a', { x: 0, y: 0, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
        graph.addNode('stn_b', { x: 100, y: 100, type: StationType.ShmetroBasic, visible: true, zIndex: 0 });
        addRayGuidedEdge(graph, 'line_ray', {
            startAngle: 0,
            endAngle: 90,
            offsetFrom: 10,
            offsetTo: 20,
            roundCornerFactor: 5,
        });
        window.graph = graph;
    });

    it('renders both circular sliders, angle inputs, and the swap button', () => {
        const attrs: RayGuidedPathAttributes = {
            startAngle: 15,
            endAngle: 105.5,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        };

        render(
            <AttrsComponent
                id="line_ray"
                attrs={attrs}
                handleAttrsUpdate={vi.fn()}
                parallelIndex={-1}
                recalculateParallelIndex={vi.fn()}
            />
        );

        const sliders = screen.getAllByRole('slider');
        expect(sliders).toHaveLength(2);
        expect(sliders[0]).toHaveAttribute('aria-valuenow', '15');
        expect(sliders[1]).toHaveAttribute('aria-valuenow', '105.5');
        expect(screen.getByRole('textbox', { name: 'Start angle' })).toHaveValue('15');
        expect(screen.getByRole('textbox', { name: 'End angle' })).toHaveValue('105.5');
        expect(screen.getByRole('button', { name: 'Swap start and end angles' })).toBeInTheDocument();
        expect(screen.queryByText('0°–359.99°')).not.toBeInTheDocument();
    });

    it('commits normalized decimal, negative, and wrapped angles on Enter and Blur without firing mid-typing', () => {
        const handleAttrsUpdate = vi.fn();
        const commonProps = {
            id: 'line_ray',
            handleAttrsUpdate,
            parallelIndex: -1,
            recalculateParallelIndex: vi.fn(),
        };
        const initialAttrs: RayGuidedPathAttributes = {
            startAngle: 0,
            endAngle: 90,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        };

        const { rerender } = render(<AttrsComponent {...commonProps} attrs={initialAttrs} />);
        const startInput = screen.getByRole('textbox', { name: 'Start angle' });

        fireEvent.change(startInput, { target: { value: '22.55' } });
        expect(handleAttrsUpdate).not.toHaveBeenCalled();

        fireEvent.keyDown(startInput, { key: 'Enter' });
        expect(handleAttrsUpdate).toHaveBeenCalledTimes(1);
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith('line_ray', { ...initialAttrs, startAngle: 22.55 });

        rerender(<AttrsComponent {...commonProps} attrs={{ ...initialAttrs, startAngle: 22.55 }} />);
        expect(screen.getAllByRole('slider')[0]).toHaveAttribute('aria-valuenow', '22.55');

        fireEvent.change(startInput, { target: { value: '-45°' } });
        expect(handleAttrsUpdate).toHaveBeenCalledTimes(1);
        fireEvent.blur(startInput);
        expect(handleAttrsUpdate).toHaveBeenCalledTimes(2);
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith('line_ray', { ...initialAttrs, startAngle: 315 });

        rerender(<AttrsComponent {...commonProps} attrs={{ ...initialAttrs, startAngle: 315 }} />);
        expect(screen.getAllByRole('slider')[0]).toHaveAttribute('aria-valuenow', '315');

        const endInput = screen.getByRole('textbox', { name: 'End angle' });
        fireEvent.change(endInput, { target: { value: '225.25' } });
        fireEvent.keyDown(endInput, { key: 'Enter' });
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith('line_ray', {
            ...initialAttrs,
            startAngle: 315,
            endAngle: 225.25,
        });
    });

    it('commits 225 when changing from 45 even though both fold to the same undirected angle', () => {
        const handleAttrsUpdate = vi.fn();
        const attrs: RayGuidedPathAttributes = {
            startAngle: 45,
            endAngle: 120,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        };

        render(
            <AttrsComponent
                id="line_ray"
                attrs={attrs}
                handleAttrsUpdate={handleAttrsUpdate}
                parallelIndex={-1}
                recalculateParallelIndex={vi.fn()}
            />
        );

        const startInput = screen.getByRole('textbox', { name: 'Start angle' });
        fireEvent.change(startInput, { target: { value: '225' } });
        fireEvent.keyDown(startInput, { key: 'Enter' });

        expect(handleAttrsUpdate).toHaveBeenCalledWith('line_ray', { ...attrs, startAngle: 225 });
    });

    it('rejects conflicting angles on Enter and reverts on Blur while keeping the conflict hint visible', () => {
        const handleAttrsUpdate = vi.fn();
        const attrs: RayGuidedPathAttributes = {
            startAngle: 45,
            endAngle: 120,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        };

        render(
            <AttrsComponent
                id="line_ray"
                attrs={attrs}
                handleAttrsUpdate={handleAttrsUpdate}
                parallelIndex={-1}
                recalculateParallelIndex={vi.fn()}
            />
        );

        const endInput = screen.getByRole('textbox', { name: 'End angle' });
        fireEvent.change(endInput, { target: { value: '225' } });
        fireEvent.keyDown(endInput, { key: 'Enter' });

        expect(handleAttrsUpdate).not.toHaveBeenCalled();
        expect(endInput).toHaveValue('225');
        expect(endInput).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByText('Angle difference must exceed 5° (mod 180°).')).toBeInTheDocument();

        fireEvent.blur(endInput);
        expect(endInput).toHaveValue('120');
        expect(endInput).not.toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByText('Angle difference must exceed 5° (mod 180°).')).toBeInTheDocument();
        expect(handleAttrsUpdate).not.toHaveBeenCalled();
    });

    it('shows an error for invalid input on Enter and reverts cleanly on Blur', () => {
        const handleAttrsUpdate = vi.fn();
        const attrs: RayGuidedPathAttributes = {
            startAngle: 45,
            endAngle: 120,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        };

        render(
            <AttrsComponent
                id="line_ray"
                attrs={attrs}
                handleAttrsUpdate={handleAttrsUpdate}
                parallelIndex={-1}
                recalculateParallelIndex={vi.fn()}
            />
        );

        const startInput = screen.getByRole('textbox', { name: 'Start angle' });
        fireEvent.change(startInput, { target: { value: 'abc' } });
        fireEvent.keyDown(startInput, { key: 'Enter' });

        expect(handleAttrsUpdate).not.toHaveBeenCalled();
        expect(startInput).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByText('Enter a valid angle.')).toBeInTheDocument();

        fireEvent.blur(startInput);
        expect(startInput).toHaveValue('45');
        expect(screen.queryByText('Enter a valid angle.')).not.toBeInTheDocument();
        expect(handleAttrsUpdate).not.toHaveBeenCalled();
    });

    it('cancels draft edits and clears errors on Escape', () => {
        const handleAttrsUpdate = vi.fn();
        const attrs: RayGuidedPathAttributes = {
            startAngle: 45,
            endAngle: 120,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        };

        render(
            <AttrsComponent
                id="line_ray"
                attrs={attrs}
                handleAttrsUpdate={handleAttrsUpdate}
                parallelIndex={-1}
                recalculateParallelIndex={vi.fn()}
            />
        );

        const startInput = screen.getByRole('textbox', { name: 'Start angle' });
        fireEvent.change(startInput, { target: { value: 'bad' } });
        fireEvent.keyDown(startInput, { key: 'Enter' });
        expect(screen.getByText('Enter a valid angle.')).toBeInTheDocument();

        fireEvent.keyDown(startInput, { key: 'Escape' });
        expect(startInput).toHaveValue('45');
        expect(screen.queryByText('Enter a valid angle.')).not.toBeInTheDocument();
        expect(handleAttrsUpdate).not.toHaveBeenCalled();
    });

    it('steps angles with ArrowUp, ArrowDown, and Shift+ArrowUp while skipping forbidden zones', () => {
        const handleAttrsUpdate = vi.fn();
        const commonProps = {
            id: 'line_ray',
            handleAttrsUpdate,
            parallelIndex: -1,
            recalculateParallelIndex: vi.fn(),
        };
        const attrs: RayGuidedPathAttributes = {
            startAngle: 84,
            endAngle: 90,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        };

        const { rerender } = render(<AttrsComponent {...commonProps} attrs={attrs} />);
        const startInput = screen.getByRole('textbox', { name: 'Start angle' });

        fireEvent.keyDown(startInput, { key: 'ArrowUp' });
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith('line_ray', { ...attrs, startAngle: 96 });

        rerender(<AttrsComponent {...commonProps} attrs={{ ...attrs, startAngle: 96 }} />);
        fireEvent.keyDown(startInput, { key: 'ArrowDown' });
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith('line_ray', { ...attrs, startAngle: 84 });

        rerender(<AttrsComponent {...commonProps} attrs={{ ...attrs, startAngle: 80 }} />);
        fireEvent.keyDown(startInput, { key: 'ArrowUp', shiftKey: true });
        expect(handleAttrsUpdate).toHaveBeenLastCalledWith('line_ray', { ...attrs, startAngle: 110 });
    });

    it('swaps startAngle and endAngle while preserving endpoint offsets', () => {
        const handleAttrsUpdate = vi.fn();
        const attrs: RayGuidedPathAttributes = {
            startAngle: 30.5,
            endAngle: 210.75,
            offsetFrom: 12,
            offsetTo: -8,
            roundCornerFactor: 6,
        };

        render(
            <AttrsComponent
                id="line_ray"
                attrs={attrs}
                handleAttrsUpdate={handleAttrsUpdate}
                parallelIndex={-1}
                recalculateParallelIndex={vi.fn()}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: 'Swap start and end angles' }));

        expect(handleAttrsUpdate).toHaveBeenCalledTimes(1);
        expect(handleAttrsUpdate).toHaveBeenCalledWith('line_ray', {
            startAngle: 210.75,
            endAngle: 30.5,
            offsetFrom: 12,
            offsetTo: -8,
            roundCornerFactor: 6,
        });
    });

    it('resyncs inputs and clears stale errors when attrs or edge id change', () => {
        const commonProps = {
            handleAttrsUpdate: vi.fn(),
            parallelIndex: -1,
            recalculateParallelIndex: vi.fn(),
        };
        const initialAttrs: RayGuidedPathAttributes = {
            startAngle: 45,
            endAngle: 120,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        };
        addRayGuidedEdge(window.graph, 'line_ray_2', {
            startAngle: 10,
            endAngle: 135,
            offsetFrom: 0,
            offsetTo: 0,
            roundCornerFactor: 10,
        });

        const { rerender } = render(<AttrsComponent {...commonProps} id="line_ray" attrs={initialAttrs} />);
        const startInput = screen.getByRole('textbox', { name: 'Start angle' });

        fireEvent.change(startInput, { target: { value: 'invalid' } });
        fireEvent.keyDown(startInput, { key: 'Enter' });
        expect(screen.getByText('Enter a valid angle.')).toBeInTheDocument();

        rerender(<AttrsComponent {...commonProps} id="line_ray" attrs={{ ...initialAttrs, startAngle: 60.25 }} />);
        expect(startInput).toHaveValue('60.25');
        expect(screen.queryByText('Enter a valid angle.')).not.toBeInTheDocument();

        fireEvent.change(startInput, { target: { value: '120' } });
        fireEvent.keyDown(startInput, { key: 'Enter' });
        expect(screen.getByText('Angle difference must exceed 5° (mod 180°).')).toBeInTheDocument();

        rerender(
            <AttrsComponent
                {...commonProps}
                id="line_ray_2"
                attrs={{ startAngle: 10, endAngle: 135, offsetFrom: 0, offsetTo: 0, roundCornerFactor: 10 }}
            />
        );
        expect(screen.getByRole('textbox', { name: 'Start angle' })).toHaveValue('10');
        expect(screen.getByRole('textbox', { name: 'End angle' })).toHaveValue('135');
        expect(screen.queryByText('Angle difference must exceed 5° (mod 180°).')).not.toBeInTheDocument();
    });
});
